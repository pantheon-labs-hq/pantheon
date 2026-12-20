// Pantheon engine: the check of Pantheon's account copy against DE's public profile (plan 52; the helper reads the
// profile every two hours after play, or at the player's interval, since 2026-12-19). Asked: "run a
// daily check against what DE's player profile looks like against what Pantheon has so we can correct any
// discrepancies, fill any gaps, and improve Pantheon's accuracy", then "On by default. Filled from DE's data, opt-out."
// Pure functions.
//
// Each difference is one of four kinds:
// - behind: Pantheon's copy is older than DE's reading and the difference fits that (more XP, a node done since);
// - older: DE's reading is older than Pantheon's copy and the difference fits that: standing (earned and spent, so it
//   goes both ways), the Warframe equipped (changed since), a lower Mastery Rank. Expected, nothing to fix;
// - gap: DE has a value Pantheon has none for (a syndicate, a node, a Steel Path tier);
// - disagree: age does not explain it (DE's older reading has more XP, more completions or a higher Mastery Rank than
//   Pantheon's newer copy, or XP on an item that copy lacks; DE's newer reading has less XP or a lower Mastery Rank;
//   the same standing with another rank, or a rank above neutral lower in the newer of the two; a name the game data
//   does not know; more missions than Pantheon recorded):
//   a rule or data to look at.
// fill() lays DE's values over the inventory for behind and gap lines (never for older lines or disagreements).
// (2026-12-18) "older" added, asked: "Correct these issues": with an 11-day-old reading of DE's, every syndicate
// whose standing had moved and the Warframe changed since were shown as disagreements.
'use strict';

(function (global) {
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const list = v => (Array.isArray(v) ? v : []);

  // One syndicate in both: { kind, note } (kind null when they agree), the one rule compare() files it by and fill()
  // fills by. Standing is earned and spent (a rank up spends it too), so any other number fits the age, whichever is
  // newer. A rank is never lost once above neutral, so a higher one in the older of the two is not age (bug hunt 3,
  // BH3-059: it was looked at only with the same standing); nor is the same standing with another rank.
  // when: whenOf(), which of the two is newer.
  function standingKind(o, a, when) {
    const sameStanding = num(o.Standing) === num(a.standing), sameTitle = a.title == null || num(o.Title) === num(a.title), newer = when === 'newer';
    const before = newer ? num(o.Title) : num(a.title), after = newer ? num(a.title) : num(o.Title);
    if (sameStanding && !sameTitle) return { kind: 'disagree', note: 'The same standing, a different rank.' };
    if (when !== 'newer' && when !== 'older') return sameStanding ? { kind: null, note: '' } : { kind: 'disagree', note: AGELESS[when] };
    if (!sameTitle && before > 0 && after < before) return { kind: 'disagree', note: 'A rank above neutral is never lost, but the ' + (newer ? 'newer reading of DE\'s' : 'newer copy of Pantheon\'s') + ' has a lower one.' };
    if (!sameStanding) return { kind: newer ? 'behind' : 'older', note: newer ? 'Pantheon\'s copy is older than DE\'s reading.' : 'DE\'s reading is older than Pantheon\'s copy.' };
    return { kind: null, note: '' };
  }

  // Which of the two is newer: 'newer' (DE's reading), 'older' (DE's reading is older), 'same' (read at the same
  // moment) or 'unknown' (no time for Pantheon's copy). Bug hunt 3, BH3-060: an equal time was "DE is older", and with
  // no copy time everything was "behind" and filled, as if the copy were known to be older.
  function whenOf(at, snapshotAt) {
    const snap = num(snapshotAt);
    return !snap ? 'unknown' : num(at) > snap ? 'newer' : num(at) < snap ? 'older' : 'same';
  }
  const AGELESS = { same: 'DE\'s reading and Pantheon\'s copy are from the same moment, so age does not explain it.', unknown: 'When Pantheon\'s copy was read is not known, so age cannot explain it.' };

  // src: { profile (source-de-profile.json), inventory (Pantheon's), snapshotAt (when that copy was read, ms),
  //   names: id -> name or null, knownItem: id -> bool, knownNode: tag -> bool, activeFrame (item type or null),
  //   ledger (missions), copies (daily lifetime numbers) }.
  // Returns { at, newer, when (whenOf), lines: [{ field, kind, id, label, ours, theirs, note }], counts: { behind, older, gap, disagree } }.
  function compare(src) {
    const s = src || {}, p = s.profile || {}, inv = s.inventory || {}, at = num(p.fetchedAt), when = whenOf(at, s.snapshotAt), newer = when === 'newer';
    const lines = [], name = id => (s.names && s.names(id)) || String(id || '').split('/').pop().replace(/([a-z])([A-Z])/g, '$1 $2');
    const add = (field, kind, id, label, ours, theirs, note) => lines.push({ field, kind, id: id || null, label, ours: ours == null ? null : ours, theirs: theirs == null ? null : theirs, note: note || '' });
    const aged = 'Pantheon\'s copy is older than DE\'s reading.', dated = 'DE\'s reading is older than Pantheon\'s copy.';
    // A difference filed by which is newer: [kind, note] when DE's reading is, when it is older, and when neither is
    // known to be (the same moment, or no time for the copy): a disagreement unless given.
    const by = (ifNewer, ifOlder, ifNeither) => when === 'newer' ? ifNewer : when === 'older' ? ifOlder : (ifNeither || ['disagree', AGELESS[when]]);
    const put = (field, k, id, label, ours, theirs) => { if (k) add(field, k[0], id, label, ours, theirs, k[1]); };

    // Mastery Rank.
    if (p.masteryRank != null && inv.PlayerLevel != null && num(p.masteryRank) !== num(inv.PlayerLevel)) {
      // A rank only goes up: higher in the newer of the two fits the age; higher in the older one does not.
      const up = num(p.masteryRank) > num(inv.PlayerLevel), says = 'DE says ' + p.masteryRank + ', Pantheon\'s ' + (newer ? 'older' : 'newer') + ' copy says ' + inv.PlayerLevel + '.';
      put('mr', by(up ? ['behind', aged] : ['disagree', says], up ? ['disagree', says] : ['older', dated]), null, 'Mastery Rank', num(inv.PlayerLevel), num(p.masteryRank));
    }
    // Mastery XP, item by item.
    const ours = new Map(list(inv.XPInfo).filter(x => x && x.ItemType).map(x => [String(x.ItemType), num(x.XP)]));
    const theirs = new Map(list(p.mastered).filter(x => x && x.item).map(x => [String(x.item), num(x.xp)]));
    for (const [id, xp] of theirs) {
      // An item the game data does not know is that one disagreement only (bug hunt 3, BH3-058: it was also "behind").
      if (s.knownItem && !s.knownItem(id)) { add('name', 'disagree', id, name(id), null, xp, 'DE lists mastery XP on an item Pantheon\'s game data does not know.'); continue; }
      if (!ours.has(id)) put('xp', by(['behind', aged], ['disagree', 'Pantheon\'s newer copy has no mastery XP on it.']), id, name(id), null, xp);
      else if (xp > ours.get(id)) put('xp', by(['behind', aged], ['disagree', 'Pantheon\'s newer copy has less XP than DE.']), id, name(id), ours.get(id), xp);
      else if (xp < ours.get(id) && (newer || when === 'same')) put('xp', by(['disagree', 'DE\'s newer reading has less XP than Pantheon\'s copy.'], null), id, name(id), ours.get(id), xp);
    }
    if ((newer || when === 'same') && theirs.size) for (const [id, xp] of ours) if (!theirs.has(id) && xp > 0) add('xp', 'disagree', id, name(id), xp, null, 'Pantheon has mastery XP on it; DE\'s newer reading does not list it.');
    // Standing.
    const synd = new Map(list(inv.Affiliations).filter(a => a && a.Tag).map(a => [String(a.Tag), a]));
    for (const a of list(p.standing)) {
      if (!a || !a.tag) continue;
      const o = synd.get(String(a.tag)), label = (s.syndicate && s.syndicate(a.tag)) || a.tag;
      if (!o) { add('standing', 'gap', a.tag, label, null, num(a.standing), 'Pantheon\'s copy has no standing with it.'); continue; }
      const k = standingKind(o, a, when);
      if (k.kind === 'disagree') add('standing', 'disagree', a.tag, label, 'rank ' + num(o.Title), 'rank ' + num(a.title), k.note);
      else if (k.kind) add('standing', k.kind, a.tag, label, num(o.Standing), num(a.standing), k.note);
    }
    // The star chart.
    const nodes = new Map(list(inv.Missions).filter(m => m && m.Tag).map(m => [String(m.Tag), m]));
    for (const m of list(p.missions)) {
      if (!m || !m.tag) continue;
      const o = nodes.get(String(m.tag)), label = (s.nodeName && s.nodeName(m.tag)) || m.tag;
      if (s.knownNode && !s.knownNode(m.tag)) { add('name', 'disagree', m.tag, label, null, null, 'DE lists a node Pantheon\'s game data does not know.'); continue; }
      const lacks = ['gap', 'Pantheon\'s copy does not have it.'], noSteel = ['gap', 'Pantheon\'s copy has no Steel Path on it.'];
      if (!o) { put('node', by(['behind', aged], lacks, lacks), m.tag, label, null, num(m.completes)); continue; }
      if (num(m.completes) > num(o.Completes)) put('node', by(['behind', aged], ['disagree', 'Pantheon\'s newer copy has fewer completions.']), m.tag, label, num(o.Completes), num(m.completes));
      if (num(m.tier) > num(o.Tier)) put('node', by(['behind', aged], noSteel, noSteel), m.tag, label + ' (Steel Path)', num(o.Tier), num(m.tier));
    }
    // The Warframe equipped.
    const deFrame = p.loadout && list(p.loadout.suits)[0];
    // Changed at will in the game: another one in the older of the two is what age gives, whichever is newer.
    if (deFrame && s.activeFrame && deFrame !== s.activeFrame) put('loadout', by(['behind', aged], ['older', dated]), deFrame, 'Warframe equipped', name(s.activeFrame), name(deFrame));
    // Lifetime missions against the missions Pantheon recorded, between the last two daily copies.
    const copies = list(s.copies).filter(c => c && c.stats && num(c.at) > 0).sort((a, b) => a.at - b.at);
    if (copies.length >= 2) {
      const a = copies[copies.length - 2], b = copies[copies.length - 1];
      const deDone = num(b.stats.MissionsCompleted) - num(a.stats.MissionsCompleted);
      const inWindow = list(s.ledger).filter(m => num(m.startedAt) >= a.at && num(m.startedAt) < b.at);
      const done = inWindow.filter(m => m.outcome === 'succeeded').length;
      if (inWindow.length && deDone > done + 2) add('missions', 'disagree', null, 'Missions completed', done, deDone, 'DE counted ' + deDone + ' missions completed between its last two readings; Pantheon recorded ' + done + ' (mission tracking missed some).');
    }
    const counts = { behind: 0, older: 0, gap: 0, disagree: 0 };
    for (const l of lines) counts[l.kind]++;
    return { at, newer, when, lines, counts };
  }

  // DE's values laid over a copy of the inventory: for behind (DE newer) and gap lines only. Returns { inv, filled }.
  // opts: { knownItem: id -> bool, knownNode: tag -> bool }, as compare() is given them: what the game data does not
  // know is a disagreement there, so it is not filled (bug hunt 3, BH3-058).
  function fill(inventory, profile, snapshotAt, opts) {
    // Only a reading known to be newer fills a behind line: not one from the same moment, nor against a copy with no time.
    const inv = JSON.parse(JSON.stringify(inventory || {})), p = profile || {}, when = whenOf(p.fetchedAt, snapshotAt), newer = when === 'newer', op = opts || {};
    const knownItem = id => !op.knownItem || op.knownItem(id), knownNode = tag => !op.knownNode || op.knownNode(tag);
    let filled = 0;
    if (newer && p.masteryRank != null && num(p.masteryRank) > num(inv.PlayerLevel)) { inv.PlayerLevel = num(p.masteryRank); filled++; }
    if (newer && list(p.mastered).length) {
      inv.XPInfo = list(inv.XPInfo).slice();
      const at = new Map(inv.XPInfo.map((x, i) => [x && x.ItemType, i]));
      for (const x of list(p.mastered)) {
        if (!x || !x.item || !knownItem(x.item)) continue;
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
          // Behind lines only: a disagreement (bug hunt 3, BH3-005: the same standing with another rank) stays as it is.
          const o = inv.Affiliations[at.get(a.tag)];
          if (standingKind(o, a, when).kind === 'behind') { inv.Affiliations[at.get(a.tag)] = Object.assign({}, o, { Standing: num(a.standing) }, a.title != null ? { Title: num(a.title) } : {}); filled++; }
        }
      }
    }
    if (list(p.missions).length) {
      inv.Missions = list(inv.Missions).slice();
      const at = new Map(inv.Missions.map((m, i) => [m && m.Tag, i]));
      for (const m of list(p.missions)) {
        if (!m || !m.tag || !knownNode(m.tag)) continue;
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

  // (2026-12-18) A reading of DE's more than 2 days old, said plainly: how old, that the helper reads it again by
  // itself (every two hours after the game was played, or every `every`: the player's interval in words, 2026-12-19),
  // and why its last try did not when it knows (watch: { triedAt, ok, problem, nextAt }, the helper's, from
  // /api/account/de-check). null for a younger reading.
  function stale(at, now, watch, every) {
    const age = num(now) - num(at), w = watch || {};
    if (!num(at) || age <= 2 * 86400000) return null;
    let said = 'DE\'s profile is ' + Math.floor(age / 86400000) + ' days old; Pantheon reads it again by itself every ' + (every || 'two hours') + ' after you\'ve played';
    if (w.triedAt && w.ok === false && w.problem) said += '. The last try (' + new Date(w.triedAt).toLocaleString() + ') did not read it: ' + String(w.problem).replace(/\.$/, '');
    if (num(w.nextAt) > num(now)) said += '. Next try after ' + new Date(w.nextAt).toLocaleString();
    return said + '.';
  }

  const api = { compare, fill, fixText, stale };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDeCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
