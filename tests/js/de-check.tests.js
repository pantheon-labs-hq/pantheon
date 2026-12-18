// Tests for the daily check against DE's profile (app/js/engine/de-check.js, plan 52), over made-up profiles and
// inventories: behind, gap and disagreement, and DE's values filled in for the first two only.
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
      && by('node', 'Node3')[0].kind === 'gap' && by('node', 'Node2')[0].kind === 'gap' && by('node', 'Node1')[0].kind === 'disagree' && by('loadout')[0].kind === 'disagree';
  });

  T('DE check (plan 52): DE\'s values are laid over a copy of the inventory for behind and gap lines; an older DE reading only fills what Pantheon lacks; the inventory is not changed', () => {
    const i = inv(), newer = D.fill(i, profile(2000), 1000).inv, older = D.fill(i, profile(1000), 2000).inv;
    const xp = (v, id) => (v.XPInfo.find(x => x.ItemType === id) || {}).XP, st = (v, t) => v.Affiliations.find(a => a.Tag === t), node = (v, t) => v.Missions.find(m => m.Tag === t);
    return newer.PlayerLevel === 21 && xp(newer, '/Made/Up/GunA') === 450000 && xp(newer, '/Made/Up/GunNew') === 2000 && st(newer, 'SyndB').Standing === 900 && st(newer, 'SyndA').Title === 3
      && node(newer, 'Node1').Completes === 5 && node(newer, 'Node2').Tier === 1 && node(newer, 'Node3').Completes === 1
      && older.PlayerLevel === 20 && xp(older, '/Made/Up/GunA') === 100000 && st(older, 'SyndB').Standing === 500 && st(older, 'SyndC').Standing === 50 && node(older, 'Node3') && node(older, 'Node2').Tier === 1 && node(older, 'Node1').Completes === 3
      && i.PlayerLevel === 20 && i.XPInfo.length === 3 && i.Missions.length === 2;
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
