// Tests for the data convergence plan, steps 1 and 2 (2026-12-19; the owner: "I want to make sure they converge into a
// holistic record and profile"): one truth for the same fact, and every store tied to its account. Made-up data only.
'use strict';

(function (T) {
  const P = window.PantheonProgress, A = window.PantheonAccount;
  const row = (id, name, category, extra) => ({ id: '/Lotus/Test/' + id, name, category, entry: Object.assign({ name }, extra || {}) });

  // --- 1b: one rule for "mastered" ---
  T('convergence 1b: the top rank comes from the game data\'s maxLevelCap, else Necramech or the name; Dual Coda counts as rank 40', () =>
    P.topRank(row('A', 'Made Up Rifle', 'Primary', { maxLevelCap: 40 })) === 40 && P.topRank(row('B', 'Made Up Rifle', 'Primary')) === 30 &&
    P.topRank(row('C', 'Mech', 'Necramech')) === 40 && P.topRank({ name: 'Dual Coda Madeup' }) === 40 && P.topRank({ source: 'MechSuits', name: 'X' }) === 40 &&
    P.topRank({ name: 'X', upgradeType: '/Lotus/Weapons/Grineer/KuvaLich/Upgrades/InnateDamageRandomMod' }) === 40 && P.maxRank(row('D', 'Paracesis', 'Melee')) === 40);
  T('convergence 1b: isMastered is XP at per x top x top; the arsenal rule takes the catalogue row when there is one, else the list\'s XP a rank', () => {
    const r = P.masteryRule(row('R', 'Rifle', 'Primary'));
    return r.per === 500 && r.top === 30 && P.isMastered(450000, r) && !P.isMastered(449999, r) && !P.isMastered(1e9, null) &&
      P.arsenalRule({ source: 'Suits', name: 'Frame' }).per === 1000 && P.arsenalRule({ source: 'LongGuns', name: 'Kuva Gun' }).top === 40 &&
      P.arsenalRule({ source: 'SpecialItems', name: 'X', perRank: 1000 }).per === 1000 && P.masteryRule(row('Mod', 'A Mod', 'Mod')) === null;
  });
  T('convergence 1b: Muninn\'s ring (the arsenal\'s mastered) and its count (Lugh\'s mastery) agree, both counting the XP EE.log saw since the copy', () => {
    const catalogue = [row('FrameA', 'Frame A', 'Warframe'), row('KuvaGun', 'Kuva Gun', 'Primary', { maxLevelCap: 40 }), row('Rifle', 'Rifle', 'Primary')];
    // Frame A is mastered in XPInfo; the Kuva Gun has XP for rank 30 only (not mastered); the Rifle gets to rank 30
    // only with the 1,000 affinity EE.log saw since the copy.
    const inv = { XPInfo: [{ ItemType: '/Lotus/Test/FrameA', XP: 900000 }, { ItemType: '/Lotus/Test/KuvaGun', XP: 450000 }, { ItemType: '/Lotus/Test/Rifle', XP: 449000 }],
      Suits: [{ ItemType: '/Lotus/Test/FrameA', XP: 900000, ItemId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaa1' } }],
      LongGuns: [{ ItemType: '/Lotus/Test/KuvaGun', XP: 450000, ItemId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaa2' } }, { ItemType: '/Lotus/Test/Rifle', XP: 449000, ItemId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaa3' } }] };
    const names = catalogue.map(r => ({ id: r.id, name: r.name, category: r.category, entry: r.entry }));
    const acct = A.buildAccount(inv, names, { eelog: { xp: { aaaaaaaaaaaaaaaaaaaaaaa3: 1000 } } });
    const ring = acct.arsenal.filter(a => a.mastered).map(a => a.type).sort().join();
    const m = P.mastery(catalogue, acct);
    return ring === '/Lotus/Test/FrameA,/Lotus/Test/Rifle' && m.mastered === 2 && m.total === 3;
  });

  // --- 1c: Janus's hours and missions come from the source that covers the span ---
  const S = window.PantheonStats, at = (y, mo, d, h) => new Date(y, mo - 1, d, h == null ? 12 : h).getTime(), NOW = at(2026, 12, 17, 15);
  const ledger = [{ startedAt: at(2026, 12, 10, 20), durationMs: 3600000, missionType: 'MT_SURVIVAL', outcome: 'succeeded', used: [] },
    { startedAt: at(2026, 12, 15, 20), durationMs: 1800000, missionType: 'MT_DEFENSE', outcome: 'succeeded', used: [] }];
  const copies = [{ day: '2026-11-01', at: at(2026, 11, 1), stats: { MissionsCompleted: 4000, TimePlayedSec: 3600000 } }, { day: '2026-12-16', at: at(2026, 12, 16), stats: { MissionsCompleted: 4363, TimePlayedSec: 3700000 } }];
  T('convergence 1c: all time shows DE\'s lifetime totals, not the 2 missions since tracking began, and says so', () => {
    const h = S.headline(S.periodStats({ missions: ledger, profile: copies }, S.periodOf('all', 0, NOW))), m = h.find(f => f.key === 'missions'), hr = h.find(f => f.key === 'hours');
    return m.value === 4363 && m.label === 'Missions completed' && m.from === 'de-profile' && m.partial === false && hr.from === 'de-profile' && hr.label === 'Hours played' && hr.text === '1,028';
  });
  T('convergence 1c: a span before tracking began takes DE\'s change over it; a span the log covers takes the log; with only the log, it is the log marked partial', () => {
    const nov = S.headline(S.periodStats({ missions: ledger, profile: copies.concat([{ day: '2026-10-01', at: at(2026, 10, 1), stats: { MissionsCompleted: 3900, TimePlayedSec: 3500000 } }]) }, S.periodOf('month', 1, NOW)));
    const wk = S.headline(S.periodStats({ missions: ledger.concat([{ startedAt: at(2026, 11, 2, 20), durationMs: 60000, used: [] }]), profile: copies }, S.periodOf('week', 0, NOW)));
    const only = S.headline(S.periodStats({ missions: ledger }, S.periodOf('all', 0, NOW))).find(f => f.key === 'missions');
    const nm = nov.find(f => f.key === 'missions'), wm = wk.find(f => f.key === 'missions');
    return nm.from === 'de-profile' && nm.value === 100 && wm.from === 'ledger' && wm.value === 1 && wm.partial === false && only.from === 'ledger' && only.partial === true && only.value === 2;
  });

  // --- 2d and 2e: what the page keeps in this browser is kept per account ---
  const KA = 'a1'.repeat(32), KB = 'b2'.repeat(32);
  const fakeStore = () => { const m = new Map(); return { m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  T('convergence 2d: the page memory of one player is read and written under the account\'s own name; with no account, under the old name', () => {
    const st = fakeStore(), S = window.PantheonAccountStorage.create(st);
    const before = S.name('pantheon.focusPlans');
    S.use(KA);
    return before === 'pantheon.focusPlans' && S.name('pantheon.focusPlans') === 'pantheon.focusPlans:' + KA && S.name('pantheon.relicViews') === 'pantheon.relicViews' &&
      S.BASES.length === 10 && S.BASES.includes('pantheon.tradeList') && ['pantheon.guidedAnswers', 'pantheon.foundrySeen', 'pantheon.relicsSeenAt', 'pantheon.athena.times', 'pantheon.loadout', 'pantheon.operator', 'pantheon.railjack'].every(b => S.BASES.includes(b));
  });
  T('convergence 2d: the old names move once to the first account told of, each copied to a backup first; a value the account had stays; the next account starts empty', () => {
    const st = fakeStore(), S = window.PantheonAccountStorage.create(st);
    st.setItem('pantheon.guidedAnswers', '{"q":true}'); st.setItem('pantheon.operator', '{"prism":"Old"}'); st.setItem('pantheon.operator:' + KA, '{"prism":"Mine"}');
    S.use(KA);
    const movedOnce = st.getItem('pantheon.guidedAnswers:' + KA) === '{"q":true}' && st.getItem('pantheon.operator:' + KA) === '{"prism":"Mine"}' && st.getItem('pantheon.guidedAnswers') === null &&
      st.getItem('pantheon.backup.pantheon.operator') === '{"prism":"Old"}' && JSON.parse(st.getItem(S.MOVED)).key === KA;
    st.setItem('pantheon.loadout', '{"late":1}');   // written under the old name after the move: not moved again
    S.use(KB);
    const S2 = window.PantheonAccountStorage.create(st);   // a page opened later reads the last account's names
    return movedOnce && st.getItem('pantheon.guidedAnswers:' + KB) === null && st.getItem('pantheon.loadout:' + KB) === null && S2.name('pantheon.loadout') === 'pantheon.loadout:' + KB;
  });
  T('convergence 2d: with the browser\'s storage full the old values stay, and go to that same account at a later start', () => {
    const st = fakeStore(), set = st.setItem; let full = true;
    st.setItem('pantheon.focusPlans', 'plans'); st.setItem('pantheon.operator', 'operator');
    st.setItem = (k, v) => { if (full && /focusPlans|operator/.test(k)) throw new Error('full'); set(k, v); };
    const S = window.PantheonAccountStorage.create(st);
    S.use(KA); full = false; S.use(KB);
    const stayed = st.getItem('pantheon.focusPlans') === 'plans' && st.getItem('pantheon.operator') === 'operator' && st.getItem('pantheon.focusPlans:' + KB) === null;
    const S2 = window.PantheonAccountStorage.create(st);
    S2.use(KB); const notOthers = st.getItem('pantheon.focusPlans:' + KB) === null;
    S2.use(KA);
    return stayed && notOthers && st.getItem('pantheon.focusPlans:' + KA) === 'plans' && st.getItem('pantheon.operator:' + KA) === 'operator' && st.getItem('pantheon.focusPlans') === null;
  });
  T('convergence 2d: the backups of the old names go at the next start that reads the new names (not in the start that moved them)', () => {
    const st = fakeStore(), S = window.PantheonAccountStorage.create(st);
    st.setItem('pantheon.focusPlans', '{"plans":{}}');
    S.use(KA); S.use(KB); S.use(KA);
    const keptFirst = st.getItem('pantheon.backup.pantheon.focusPlans') === '{"plans":{}}';
    const S2 = window.PantheonAccountStorage.create(st);
    S2.use(KA);
    return keptFirst && st.getItem('pantheon.backup.pantheon.focusPlans') === null && st.getItem('pantheon.focusPlans:' + KA) === '{"plans":{}}' && st.getItem(S.MOVED) !== null;
  });
  T('convergence 2e: an account switch tells the pages (once a change), and the Guided path\'s answers, the Focus plans and Ganesha\'s goals shown are the new account\'s', () => {
    const P2 = window.PantheonAccountStorage, ls = window.localStorage;
    const saved = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); saved.push([k, ls.getItem(k)]); }
    const was = P2.current();
    let told = 0; P2.onSwitch(() => { told++; });
    try {
      P2.use(KA); P2.use(KA);
      ls.setItem(P2.name('pantheon.guidedAnswers'), '{"cvQuestion":true}');
      ls.setItem(P2.name('pantheon.focusPlans'), '{"plans":{},"count":true}');
      const goalsWere = ganeshaGoals; ganeshaGoals = [];
      P2.use(KA); P2.use(KB);
      const onB = [guidedAnswers().cvQuestion === true, focusPlanState.count, ganeshaGoals === null];
      ganeshaGoals = goalsWere;
      P2.use(KA);
      const onA = [guidedAnswers().cvQuestion === true, focusPlanState.count];
      return told >= 2 && onB[0] === false && onB[1] === false && onB[2] && onA[0] === true && onA[1] === true;
    } finally {
      ls.clear(); for (const [k, v] of saved) ls.setItem(k, v);
      P2.use(was);
    }
  });
})(window.PantheonTest);
