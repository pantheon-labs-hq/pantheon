// Tests for laying the account record over the copy (app/js/engine/account.js: fromRecord, recordSource; data
// convergence step 3), on a made-up inventory and a made-up record as the helper's Get-PantheonAccountRecord gives it.
'use strict';

(function (T) {
  const A = window.PantheonAccount;
  const HOUR = 3600000, DAY = 86400000, WEEK = 7 * DAY;
  const MONDAY = 20822 * DAY;                 // Monday 4 January 2027 00:00 UTC
  const NOW = MONDAY + 2 * DAY + 18 * HOUR;   // Wednesday 18:00 UTC
  const COPY = NOW - 5 * HOUR, DE = NOW - 3 * HOUR;
  const stamp = ms => ({ $date: { $numberLong: String(ms) } });
  const ID = (n) => String(n).padStart(24, 'a');
  const inv = () => ({
    PlayerLevel: 10, PremiumCredits: 50, RegularCredits: 7,
    Suits: [{ ItemType: '/Lotus/Powersuits/Test/Test', ItemId: { $oid: ID(1) }, XP: 100000 }],
    XPInfo: [{ ItemType: '/Lotus/Weapons/Test/Old', XP: 450000 }],
    Missions: [{ Tag: 'SolNode1', Completes: 3 }],
    Affiliations: [{ Tag: 'CetusSyndicate', Standing: 100, Title: 1 }],
    DescentRewards: [{ Category: 'DM_COH_NORMAL', Expiry: stamp(MONDAY + WEEK), FloorClaimed: 3, PendingRewards: [] }],
    CompletedSorties: [],
    PeriodicMissionCompletions: [{ tag: 'GetClem', date: stamp(MONDAY - 2 * DAY) }]
  });
  const fld = (value, source, at, extra) => Object.assign({ value, source, at, chain: 1, sure: 'read', alternatives: [] }, extra || {});
  const record = () => ({
    v: 1, copy: { source: 'aleca', at: COPY, count: 3 }, de: { at: DE, count: 1, fill: true }, eelog: { after: COPY, lastAt: NOW - HOUR, facts: 4 },
    fields: {
      'cur:PlayerLevel': fld(11, 'de-profile', DE, { alternatives: [{ value: 10, source: 'aleca', at: COPY, kind: 'replaced' }] }),
      'cur:RegularCredits': fld(7, 'aleca', COPY),
      'cur:PremiumCredits': fld(65, 'eelog', NOW - HOUR, { sure: 'worked-out' }),
      ['xp|' + ID(1)]: fld(105000, 'eelog', NOW - HOUR, { sure: 'worked-out' }),
      ['xp|' + ID(5)]: fld(300, 'eelog', NOW - HOUR, { sure: 'estimate' }),
      'mxp|/Lotus/Weapons/Test/New': fld(450000, 'de-profile', DE),
      'mxp|/Lotus/Weapons/Test/Unknown': fld(1, 'de-profile', DE),
      'node|SolNode1': fld(3, 'aleca', COPY, { alternatives: [{ value: 2, source: 'de-profile', at: DE, kind: 'lower' }] }),
      'node|SolNode9': fld(1, 'de-profile', DE),
      'node|NotANode': fld(1, 'de-profile', DE),
      'standing|CetusSyndicate': fld(80, 'de-profile', DE),
      ['descent|DM_COH_HARD|' + (MONDAY + WEEK)]: fld(6, 'eelog', NOW - 2 * HOUR),
      ['sortie|SolNode2_' + ID(9)]: fld(1, 'eelog', NOW - 3 * HOUR),
      'periodic|HardDaily1': fld(NOW - 4 * HOUR, 'eelog', NOW - 4 * HOUR),
      'loadout|suit': fld('/Lotus/Powersuits/Test/Test', 'de-profile', DE),
      'cur:PlayerLevel2': fld('x', 'de-profile', DE)
    }
  });
  const known = { knownItem: id => id !== '/Lotus/Weapons/Test/Unknown', knownNode: tag => tag !== 'NotANode' };

  T('record over the copy: DE\'s newer values are written back (Mastery Rank, standing, a mastered item and a node the copy lacks)', () => {
    const r = A.fromRecord(inv(), record(), known), i = r.inv;
    return i.PlayerLevel === 11 && i.Affiliations[0].Standing === 80 && i.Affiliations[0].Title === 1 &&
      i.XPInfo.some(x => x.ItemType === '/Lotus/Weapons/Test/New' && x.XP === 450000) && i.Missions.some(m => m.Tag === 'SolNode9' && m.Completes === 1) && r.laid.filled === 4;
  });
  T('record over the copy: an item or node the catalogue does not know is not added; the copy\'s own values are left as they are', () => {
    const r = A.fromRecord(inv(), record(), known), i = r.inv;
    return !i.XPInfo.some(x => x.ItemType === '/Lotus/Weapons/Test/Unknown') && !i.Missions.some(m => m.Tag === 'NotANode') && i.Missions.find(m => m.Tag === 'SolNode1').Completes === 3 && i.RegularCredits === 7;
  });
  T('record over the copy: what EE.log saw is laid over it (platinum, this week\'s Descendia floor, a sortie, a periodic mission), counted apart', () => {
    const r = A.fromRecord(inv(), record(), known), i = r.inv;
    return i.PremiumCredits === 65 && i.DescentRewards.some(d => d.Category === 'DM_COH_HARD' && d.FloorClaimed === 6) && i.CompletedSorties.includes('SolNode2_' + ID(9)) &&
      i.PeriodicMissionCompletions.some(p => p.tag === 'HardDaily1') && r.laid.sorties === 1 && r.laid.periodic === 1 && r.laid.descent.length === 1 && r.laid.descent[0].from === 0;
  });
  T('record over the copy: logged item XP comes back as gains for buildAccount (an item the copy does not have is left out), not written into the item', () => {
    const r = A.fromRecord(inv(), record(), known);
    return r.laid.xp[ID(1)] === 5000 && !(ID(5) in r.laid.xp) && r.inv.Suits[0].XP === 100000;
  });
  T('record over the copy: the copy given is not changed', () => {
    const c = inv(); A.fromRecord(c, record(), known);
    return c.PlayerLevel === 10 && c.Missions.length === 1 && c.Affiliations[0].Standing === 100 && c.CompletedSorties.length === 0;
  });
  T('record over the copy: a record made from an older copy than this one is not used', () => {
    const r = A.fromRecord(inv(), record(), Object.assign({ copyAt: COPY + 1 }, known));
    return r.record === null && r.laid.behind === true && r.inv.PlayerLevel === 10;
  });
  T('record over the copy: no record, or one that is not a record, leaves the copy as it is (never throws)', () => {
    const bad = [null, undefined, 'x', 5, {}, { fields: [] }, { fields: { 'cur:PlayerLevel': null, 'node|X': 'y', 'xp|zz': { value: NaN, source: 'eelog' } } }];
    return bad.every(b => { const r = A.fromRecord(inv(), b, known); return r.inv.PlayerLevel === 10 && r.laid.filled === 0 && r.laid.eelog === 0; });
  });
  T('record source: where a fact came from and how old it is, in words; nothing for a fact the record does not have', () => {
    const rec = record();
    rec.fields['cur:PlayerLevel'].alternatives.push({ value: 12, source: 'json', at: COPY - DAY, kind: 'disagree' });
    const a = A.recordSource(rec, 'cur:PlayerLevel', NOW), b = A.recordSource(rec, 'cur:PremiumCredits', NOW), c = A.recordSource(rec, 'nope', NOW), d = A.recordSource(null, 'x', NOW);
    return a.text === 'DE\'s profile, 3 hours ago (1 source disagrees)' && b.text === 'the game\'s log, 1 hour ago, worked out' && c === null && d === null &&
      !/undefined|NaN|null|object/.test(a.text + b.text);
  });
  // ---- the companion bench after an account switch (found in steps 1-2) ----
  // A bench filled from account A (your copy, or a loadout's) kept showing after a switch to B. The page file's switch
  // line is read from the file and run against made-up benches.
  T('record: a companion or vehicle bench filled from the account is emptied when another account is chosen; a saved or own build stays', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/js/hephaestus-companion.js', false); x.send();
    const src = x.status === 200 || x.status === 0 ? x.responseText : '';
    const line = src.split('\n').find(l => /^if \(typeof PantheonAccountStorage/.test(l) && /companionBench, vehicleBench/.test(l));
    if (!line) return false;
    let told = null; const storage = { onSwitch: fn => { told = fn; } };
    const bench = from => { const b = { state: { from }, cleared: 0 }; b.clear = () => { b.cleared++; b.state.from = ''; }; return b; };
    const c = bench('Your Madeup Kubrow from your account.'), v = bench('The weapon build \u201cMine\u201d on Madeup.');
    new Function('PantheonAccountStorage', 'companionBench', 'vehicleBench', line)(storage, c, v);
    if (typeof told !== 'function') return false;
    told();
    const c2 = bench('From the loadout \u201cA\u201d (config A).'), v2 = bench('');
    new Function('PantheonAccountStorage', 'companionBench', 'vehicleBench', line)(storage, c2, v2); told();
    return c.cleared === 1 && v.cleared === 0 && c2.cleared === 1 && v2.cleared === 0;
  });
  // ---- a beast's claws are a companion's weapon (walkthrough fixes, master 5a187ea) ----
  T('arsenal: a beast\'s claws, kept with the exalted items, are grouped as a companion weapon; an exalted weapon stays exalted', () => {
    const a = A.buildAccount({ SpecialItems: [{ ItemType: '/Lotus/Types/Friendly/Pets/BeastWeapons/MadeUpPetWeapon', ItemId: { $oid: ID(21) }, XP: 0 }, { ItemType: '/Lotus/Powersuits/MadeUp/MadeUpExaltedBlade', ItemId: { $oid: ID(22) }, XP: 0 }] }, []);
    const claws = a.arsenal.find(x => x.type === '/Lotus/Types/Friendly/Pets/BeastWeapons/MadeUpPetWeapon'), blade = a.arsenal.find(x => x.type === '/Lotus/Powersuits/MadeUp/MadeUpExaltedBlade');
    return !!claws && !!blade && claws.group === 'Companion weapon' && claws.source === 'SpecialItems' && blade.group !== 'Companion weapon';
  });
})(window.PantheonTest);
