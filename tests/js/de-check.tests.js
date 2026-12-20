// Tests for the daily check against DE's profile (app/js/engine/de-check.js, plan 52), over made-up profiles and
// inventories: behind, older, gap and disagreement, and DE's values filled in for behind and gap only.
'use strict';

(function (T) {
  const D = window.PantheonDeCheck;
  const inv = () => ({ PlayerLevel: 20,
    XPInfo: [{ ItemType: '/Made/Up/FrameA', XP: 900000 }, { ItemType: '/Made/Up/GunA', XP: 100000 }, { ItemType: '/Made/Up/GunGone', XP: 5000 }],
    Affiliations: [{ Tag: 'SyndA', Standing: 1000, Title: 2 }, { Tag: 'SyndB', Standing: 500, Title: 1 }],
    Missions: [{ Tag: 'Node1', Completes: 3 }, { Tag: 'Node2', Completes: 1 }] });
  const profile = at => ({ fetchedAt: at, masteryRank: 21,
    mastered: [{ item: '/Made/Up/FrameA', xp: 900000 }, { item: '/Made/Up/GunA', xp: 450000 }, { item: '/Made/Up/GunNew', xp: 2000 }, { item: '/Made/Up/Strange', xp: 10 }],
    standing: [{ tag: 'SyndA', standing: 1000, title: 3 }, { tag: 'SyndB', standing: 900, title: 1 }, { tag: 'SyndC', standing: 50, title: 0 }],
    missions: [{ tag: 'Node1', completes: 5 }, { tag: 'Node2', completes: 1, tier: 1 }, { tag: 'Node3', completes: 1 }],
    loadout: { suits: ['/Made/Up/FrameA'] } });
  const known = id => id !== '/Made/Up/Strange';
  const base = (at, snap) => ({ profile: profile(at), inventory: inv(), snapshotAt: snap, names: id => id.split('/').pop(), knownItem: known, knownNode: () => true, activeFrame: '/Made/Up/FrameA' });

  T('DE check (plan 52): when DE\'s reading is newer, more XP, new items, more standing and completions are behind; a gap is a gap; age cannot explain a rank with the same standing or an unknown item', () => {
    const r = D.compare(base(2000, 1000)), by = (f, id) => r.lines.filter(l => l.field === f && (id == null || l.id === id));
    return r.newer && by('mr')[0].kind === 'behind' && by('xp', '/Made/Up/GunA')[0].kind === 'behind' && by('xp', '/Made/Up/GunNew')[0].kind === 'behind'
      && by('xp', '/Made/Up/GunGone')[0].kind === 'disagree' && by('name', '/Made/Up/Strange')[0].kind === 'disagree'
      && by('standing', 'SyndA')[0].kind === 'disagree' && by('standing', 'SyndB')[0].kind === 'behind' && by('standing', 'SyndC')[0].kind === 'gap'
      && by('node', 'Node1')[0].kind === 'behind' && by('node', 'Node2')[0].kind === 'behind' && by('node', 'Node3')[0].kind === 'behind' && by('loadout').length === 0
      && r.counts.disagree === 3 && r.counts.gap === 1;
  });

  T('DE check (plan 52): when Pantheon\'s copy is newer, DE having more is a disagreement, missing nodes and Steel Path are gaps, and Pantheon having more is fine', () => {
    const b = base(1000, 2000); b.profile.mastered[1].xp = 50000; b.activeFrame = '/Made/Up/FrameB';
    const r = D.compare(b), by = (f, id) => r.lines.filter(l => l.field === f && (id == null || l.id === id));
    return !r.newer && by('mr')[0].kind === 'disagree' && by('xp', '/Made/Up/GunA').length === 0 && by('xp', '/Made/Up/GunNew')[0].kind === 'disagree' && by('xp', '/Made/Up/GunGone').length === 0
      && by('node', 'Node3')[0].kind === 'gap' && by('node', 'Node2')[0].kind === 'gap' && by('node', 'Node1')[0].kind === 'disagree' && by('loadout')[0].kind === 'older';
  });

  // (2026-12-18, asked: "Correct these issues") An 11-day-old reading of DE's showed every syndicate whose standing had
  // moved, and the Warframe changed since, as disagreements.
  T('DE check (2026-12-18): when DE\'s reading is older, standing that moved either way, the Warframe changed since and a lower Mastery Rank are "older", counted apart; the same standing with another rank, a higher rank, more XP and more completions still disagree', () => {
    const b = base(1000, 2000);
    b.profile.masteryRank = 19; b.activeFrame = '/Made/Up/FrameB';
    b.profile.standing = [{ tag: 'SyndA', standing: 1000, title: 3 }, { tag: 'SyndB', standing: 900, title: 1 }, { tag: 'SyndD', standing: 100, title: 0 }];
    b.inventory.Affiliations.push({ Tag: 'SyndD', Standing: 4000, Title: 1 });
    const r = D.compare(b), by = (f, id) => r.lines.filter(l => l.field === f && (id == null || l.id === id));
    const higher = D.compare(Object.assign(base(1000, 2000), { activeFrame: '/Made/Up/FrameA' })), mrUp = higher.lines.find(l => l.field === 'mr');
    return !r.newer && by('mr')[0].kind === 'older' && by('standing', 'SyndB')[0].kind === 'older' && by('standing', 'SyndD')[0].kind === 'older'
      && by('standing', 'SyndA')[0].kind === 'disagree' && by('loadout')[0].kind === 'older' && by('loadout')[0].note === 'DE\'s reading is older than Pantheon\'s copy.'
      && by('xp', '/Made/Up/GunA')[0].kind === 'disagree' && by('node', 'Node1')[0].kind === 'disagree' && by('name', '/Made/Up/Strange')[0].kind === 'disagree'
      && r.counts.older === 4 && r.counts.disagree === r.lines.filter(l => l.kind === 'disagree').length && r.counts.disagree === 5
      && mrUp.kind === 'disagree' && higher.lines.filter(l => l.field === 'loadout').length === 0 && D.compare(base(2000, 1000)).counts.older === 0;
  });

  T('DE check (2026-12-18): "older" lines are never filled: an older reading leaves standing that moved and the rank as Pantheon has them', () => {
    const b = base(1000, 2000); b.profile.masteryRank = 19;
    const f = D.fill(b.inventory, b.profile, 2000).inv, st = t => f.Affiliations.find(a => a.Tag === t);
    return f.PlayerLevel === 20 && st('SyndB').Standing === 500 && st('SyndA').Title === 2 && st('SyndC').Standing === 50;
  });

  T('DE check (2026-12-18): a reading of DE\'s more than 2 days old is said plainly, with the helper\'s last try when it failed; younger ones say nothing', () => {
    const day = 86400000, now = 100 * day;
    const fresh = D.stale(now - 2 * day, now, null), none = D.stale(0, now, null);
    const old = D.stale(now - 11 * day, now, null);
    const why = D.stale(now - 11 * day, now, { triedAt: now - 3600000, ok: false, problem: 'DE is limiting requests from this network.', nextAt: now + 3600000 });
    const fine = D.stale(now - 3 * day, now, { triedAt: now - 60000, ok: true, problem: '', nextAt: now - 1 });
    return fresh === null && none === null && old === 'DE\'s profile is 11 days old; Pantheon reads it again by itself every two hours after you\'ve played.'
      && /^DE's profile is 11 days old; Pantheon reads it again by itself every two hours after you\'ve played\. The last try \(.+\) did not read it: DE is limiting requests from this network\. Next try after .+\.$/.test(why)
      && fine === 'DE\'s profile is 3 days old; Pantheon reads it again by itself every two hours after you\'ve played.'
      && D.stale(now - 3 * day, now, null, '1.5 hours') === 'DE\'s profile is 3 days old; Pantheon reads it again by itself every 1.5 hours after you\'ve played.';   // (2026-12-19) the player's interval
  });

  T('DE check (plan 52): DE\'s values are laid over a copy of the inventory for behind and gap lines; an older DE reading only fills what Pantheon lacks; the inventory is not changed', () => {
    const i = inv(), newer = D.fill(i, profile(2000), 1000).inv, older = D.fill(i, profile(1000), 2000).inv;
    const xp = (v, id) => (v.XPInfo.find(x => x.ItemType === id) || {}).XP, st = (v, t) => v.Affiliations.find(a => a.Tag === t), node = (v, t) => v.Missions.find(m => m.Tag === t);
    return newer.PlayerLevel === 21 && xp(newer, '/Made/Up/GunA') === 450000 && xp(newer, '/Made/Up/GunNew') === 2000 && st(newer, 'SyndB').Standing === 900 && st(newer, 'SyndA').Title === 2
      && node(newer, 'Node1').Completes === 5 && node(newer, 'Node2').Tier === 1 && node(newer, 'Node3').Completes === 1
      && older.PlayerLevel === 20 && xp(older, '/Made/Up/GunA') === 100000 && st(older, 'SyndB').Standing === 500 && st(older, 'SyndC').Standing === 50 && node(older, 'Node3') && node(older, 'Node2').Tier === 1 && node(older, 'Node1').Completes === 3
      && i.PlayerLevel === 20 && i.XPInfo.length === 3 && i.Missions.length === 2;
  });

  // (Bug hunt 3, BH3-005) A rank listed as a disagreement (the same standing, another rank) was filled all the same.
  T('DE check (BH3-005): a disagreement is never filled: the same standing with another rank keeps Pantheon\'s rank, and the count of values filled leaves it out', () => {
    const i = inv(), p = profile(2000);
    p.mastered = []; p.missions = []; p.masteryRank = 20; p.standing = [{ tag: 'SyndA', standing: 1000, title: 3 }, { tag: 'SyndB', standing: 900, title: 1 }];
    const r = D.compare({ profile: p, inventory: i, snapshotAt: 1000 }), f = D.fill(i, p, 1000), st = t => f.inv.Affiliations.find(a => a.Tag === t);
    return r.lines.find(l => l.id === 'SyndA').kind === 'disagree' && st('SyndA').Title === 2 && st('SyndB').Standing === 900 && f.filled === 1;
  });

  // (Bug hunt 3, BH3-059) A rank above neutral is never lost, so a higher one in the older of the two cannot be age.
  T('DE check (BH3-059): a higher rank above neutral in the older of the two disagrees whatever the standing; a newer reading with a lower rank is not filled; a rank that went up still fits the age', () => {
    const older = (dTitle, oTitle, dSt, oSt) => D.compare({ profile: { fetchedAt: 1000, standing: [{ tag: 'S', standing: dSt, title: dTitle }] }, inventory: { Affiliations: [{ Tag: 'S', Standing: oSt, Title: oTitle }] }, snapshotAt: 2000 }).lines[0];
    const newerP = { fetchedAt: 2000, standing: [{ tag: 'S', standing: 100, title: 1 }] }, newerI = { Affiliations: [{ Tag: 'S', Standing: 5000, Title: 3 }] };
    const down = D.compare({ profile: newerP, inventory: newerI, snapshotAt: 1000 }).lines[0], kept = D.fill(newerI, newerP, 1000);
    const up = D.compare({ profile: { fetchedAt: 2000, standing: [{ tag: 'S', standing: 100, title: 4 }] }, inventory: newerI, snapshotAt: 1000 }).lines[0];
    const neutral = older(0, -1, 500, -2000);
    return older(4, 2, 100, 9000).kind === 'disagree' && /rank/.test(older(4, 2, 100, 9000).note) && older(2, 3, 100, 9000).kind === 'older'
      && down.kind === 'disagree' && kept.filled === 0 && kept.inv.Affiliations[0].Title === 3 && up.kind === 'behind' && neutral.kind === 'older';
  });

  // (Bug hunt 3, BH3-058) "Unknown Thing" was under Disagreements and under Behind DE, and its XP was filled.
  T('DE check (BH3-058): an item or node the game data does not know is one disagreement only, and is not filled when fill is told what is known', () => {
    const b = base(2000, 1000); b.knownNode = t => t !== 'Node3';
    const r = D.compare(b), of = id => r.lines.filter(l => l.id === id);
    const f = D.fill(b.inventory, b.profile, 1000, { knownItem: known, knownNode: b.knownNode }).inv, plain = D.fill(b.inventory, b.profile, 1000).inv;
    return of('/Made/Up/Strange').length === 1 && of('/Made/Up/Strange')[0].field === 'name' && of('Node3').length === 1 && of('Node3')[0].field === 'name'
      && !f.XPInfo.some(x => x.ItemType === '/Made/Up/Strange') && !f.Missions.some(m => m.Tag === 'Node3') && f.XPInfo.some(x => x.ItemType === '/Made/Up/GunNew')
      && plain.XPInfo.some(x => x.ItemType === '/Made/Up/Strange');
  });

  // (Bug hunt 3, BH3-060) An equal time was "DE is older"; with no time for the copy everything was "behind" and filled.
  T('DE check (BH3-060): a reading from the same moment as the copy, or a copy with no time, explains nothing by age: no behind or older lines, a plain note, and only gaps filled', () => {
    const same = D.compare(base(1000, 1000)), none = D.compare(base(2000, 0)), kinds = r => r.lines.map(l => l.kind);
    const xp = (v, id) => (v.XPInfo.find(x => x.ItemType === id) || {}).XP, st = (v, t) => v.Affiliations.find(a => a.Tag === t);
    const fs = D.fill(inv(), profile(1000), 1000).inv, fn = D.fill(inv(), profile(2000), 0).inv;
    return same.when === 'same' && !same.newer && !kinds(same).includes('behind') && !kinds(same).includes('older') && /same moment/.test(same.lines.find(l => l.field === 'mr').note)
      && same.lines.find(l => l.id === 'SyndB').kind === 'disagree' && same.lines.find(l => l.id === 'SyndC').kind === 'gap'
      && none.when === 'unknown' && !kinds(none).includes('behind') && /not known/.test(none.lines.find(l => l.id === '/Made/Up/GunA').note)
      && fs.PlayerLevel === 20 && xp(fs, '/Made/Up/GunA') === 100000 && st(fs, 'SyndB').Standing === 500 && st(fs, 'SyndC').Standing === 50
      && fn.PlayerLevel === 20 && xp(fn, '/Made/Up/GunA') === 100000 && st(fn, 'SyndB').Standing === 500
      && D.compare(base(2000, 1000)).when === 'newer' && D.compare(base(1000, 2000)).when === 'older';
  });

  T('DE check (plan 52): more missions counted by DE between two readings than Pantheon recorded is a disagreement; the text to copy for a fix has no id of the account', () => {
    const b = base(2000, 1000);
    b.copies = [{ at: 100, stats: { MissionsCompleted: 10 } }, { at: 900, stats: { MissionsCompleted: 20 } }];
    b.ledger = [{ startedAt: 200, outcome: 'succeeded' }, { startedAt: 300, outcome: 'succeeded' }, { startedAt: 950, outcome: 'succeeded' }];
    const r = D.compare(b), m = r.lines.find(l => l.field === 'missions'), t = D.fixText(m, '2026.12.17');
    const fine = D.compare(Object.assign(base(2000, 1000), { copies: b.copies, ledger: [] })).lines.filter(l => l.field === 'missions').length;
    return m.kind === 'disagree' && m.ours === 2 && m.theirs === 10 && fine === 0 && /Pantheon: 2/.test(t) && /DE: 10/.test(t) && /Game version: 2026\.12\.17/.test(t);
  });
})(window.PantheonTest);
