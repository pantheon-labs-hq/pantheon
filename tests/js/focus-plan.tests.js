// Tests for planning Focus ways (wave G [55], 2026-12-18): app/js/engine/focus-plan.js, the five ways that were words
// only (app/js/engine/amp.js), and the plan on the Focus tree (app/js/focus-tree.js). Made-up accounts and made-up
// game records; the costs are the WARFRAME Wiki's tiers, worked out by hand here.
'use strict';

(function (T) {
  const P = () => window.PantheonFocusPlan;
  // A made-up tree in Madurai's shape: Phoenix Talons in the middle.
  const EDGES = [['Inner Gaze', 'Eternal Gaze'], ['Inner Gaze', 'Phoenix Talons'], ['Power Transfer', 'Phoenix Talons'], ['Phoenix Talons', 'Contamination Wave'],
    ['Phoenix Talons', 'Void Strike'], ['Phoenix Talons', 'Chained Sling'], ['Contamination Wave', 'Distilled Contamination'], ['Void Strike', 'Void Fuel'], ['Chained Sling', 'Sling Strength']];

  T('Focus plan: a rank\'s cost by the wiki\'s three tiers, the Tauron Strike takes the artifact then Focus and a resource, an artifact way costs Focus and a resource, a way not in the table has none', () => {
    const p = P(), c = (w, r) => p.costOf(w, r);
    return c('Phoenix Talons', 0).focus === 25000 && c('Phoenix Talons', 3).focus === 200000 && c('Void Strike', 1).focus === 105000 && c('Void Fuel', 0).focus === 95000 && c('Void Fuel', 3).focus === 600000
      && c('Thara Tauron Strike', 0).artifact === true && c('Thara Tauron Strike', 0).focus === 0 && c('Thara Tauron Strike', 2).focus === 325000 && c('Thara Tauron Strike', 2).items['Lyroic Bridge'] === 3
      && c('Rain of Arrows', 3).focus === 600000 && c('Rain of Arrows', 3).items['Ascaris Prime'] === 6 && c('Downpour', 0).items['Ren Hypercore'] === 2
      && c('Made-up Way', 0) === null && p.schoolOf("Killer's Rush") === 'Naramon' && p.centreOf('Zenurik') === 'Energy Pulse' && p.dailyCap(20) === 350000 && p.dailyCap(0) === 250000;
  });

  T('Focus plan: a way far from the middle brings the ways before it (cheapest path), in order, with the Focus, the days at the cap and what the account still has to earn', () => {
    const r = P().plan({ school: 'Madurai', edges: EDGES, have: {}, want: { 'Void Fuel': 1 }, points: 100000, mr: 10 });
    const order = r.steps.map(s => s.way + ':' + s.rank).join(',');
    // 25,000 (Phoenix Talons) + 60,000 (Void Strike) + 95,000 + 160,000 (Void Fuel ranks 1 and 2) = 340,000; 240,000 to earn at 300,000 a day: 1 day.
    return order === 'Phoenix Talons:0,Void Strike:0,Void Fuel:0,Void Fuel:1' && r.focus === 340000 && r.short === 240000 && r.days === 1 && r.cap === 300000
      && r.steps[0].why === 'needed before Void Fuel' && r.steps[2].why === 'asked' && r.open === 0 && !r.needsArtifact;
  });

  T('Focus plan: ranks held are not paid again, a way held opens the path, a school not opened costs 50,000, a waybound made universal costs 750,000 and a Brilliant Eidolon Shard at its top rank', () => {
    const have = { 'Phoenix Talons': { level: 3 }, 'Inner Gaze': { level: 1 } };
    const r = P().plan({ school: 'Madurai', edges: EDGES, have, want: { 'Eternal Gaze': 0 }, unbind: ['Inner Gaze'], schoolOpen: false, points: 0 });
    // Inner Gaze ranks 3 and 4 (215,000 + 400,000), then unbound (750,000); Eternal Gaze rank 1 (95,000): 1,460,000 and 50,000 to open.
    const unb = r.steps.find(s => s.unbind);
    return r.steps.length === 4 && !r.steps.some(s => s.way === 'Phoenix Talons') && r.focus === 1460000 && r.open === 50000 && r.short === 1510000
      && unb.way === 'Inner Gaze' && unb.items['Brilliant Eidolon Shard'] === 1 && r.items['Brilliant Eidolon Shard'] === 1
      && P().plan({ school: 'Madurai', edges: EDGES, have: { 'Inner Gaze': { level: 3, universal: true } }, unbind: ['Inner Gaze'] }).steps.length === 0;
  });

  T('Focus plan: the Tauron Strike asks for the artifact when the account has none; a way the table does not hold is named; a school Pantheon does not know gives an empty plan', () => {
    const edges = EDGES.concat([['Phoenix Talons', 'Thara Tauron Strike']]);
    const r = P().plan({ school: 'Madurai', edges, have: { 'Phoenix Talons': { level: 0 } }, want: { 'Thara Tauron Strike': 1, 'Made-up Way': 2 }, hasArtifact: false });
    const withArt = P().plan({ school: 'Madurai', edges, have: { 'Phoenix Talons': { level: 0 } }, want: { 'Thara Tauron Strike': 1 }, hasArtifact: true });
    return r.needsArtifact === true && withArt.needsArtifact === false && r.focus === 160000 && r.items['Lyroic Bridge'] === 2 && r.unknown.join() === 'Made-up Way'
      && P().plan({ school: 'Nowhere' }).steps.length === 0;
  });

  T('Focus plan: every way to its top rank on a made-up full tree adds up to the tiers by hand, and both waybound ways are made universal', () => {
    const p = P(), names = ['Phoenix Talons', 'Power Transfer', 'Void Strike', 'Void Fuel', 'Contamination Wave', 'Distilled Contamination', 'Chained Sling', 'Sling Strength', 'Inner Gaze', 'Eternal Gaze'];
    const m = p.maxWant('Madurai', names), r = p.plan({ school: 'Madurai', edges: EDGES, have: {}, want: m.want, unbind: m.unbind });
    // centre 380,000; five "next" ways 5 x 780,000; four outer ways 4 x 1,180,000; two unbinds 1,500,000.
    return Object.keys(m.want).length === 10 && m.unbind.sort().join() === 'Eternal Gaze,Inner Gaze' && r.focus === 380000 + 5 * 780000 + 4 * 1180000 + 1500000 && r.steps.length === 42;
  });

  T('Focus plan: the account\'s ways by school (the higher of two records of one name, universal kept), the ways once a plan is done, and a kept plan cleaned', () => {
    const p = P(), table = [{ uniqueName: '/F/Talons', name: 'Phoenix Talons', polarity: 'AP_ATTACK', levelStats: [{}, {}, {}, {}] }, { uniqueName: '/F/Shell', name: 'Guardian Shell', polarity: 'AP_DEFENSE', levelStats: [{}, {}, {}, {}] },
      { uniqueName: '/F/OldShell', name: 'Guardian Shell', polarity: 'AP_DEFENSE', levelStats: [{}, {}, {}, {}, {}, {}] }, { uniqueName: '/F/Gaze', name: 'Inner Gaze', polarity: 'AP_ATTACK', levelStats: [{}, {}, {}, {}] }];
    const h = p.held(table, [{ id: '/F/Talons', level: 2 }, { id: '/F/OldShell', level: 0 }, { id: '/F/Shell', level: 3 }, { id: '/F/Gaze', level: 3, universal: true }, { id: '/F/Unknown', level: 1 }]);
    const after = p.afterPlan(table, [{ id: '/F/Talons', level: 1 }], 'Madurai', { 'Phoenix Talons': 3 }, ['Inner Gaze']);
    const clean = p.cleanPlans({ Madurai: { want: { 'Phoenix Talons': 9, 'Made-up': 1, 'Void Fuel': 1 }, unbind: ['Inner Gaze', 'Phoenix Talons'] }, Nowhere: { want: { a: 1 } }, Vazarin: { want: {} } });
    return h.Madurai['Phoenix Talons'].level === 2 && h.Vazarin['Guardian Shell'].level === 3 && h.Madurai['Inner Gaze'].universal === true && Object.keys(h.Zenurik).length === 0
      && after.find(u => u.id === '/F/Talons').level === 3 && after.find(u => u.id === '/F/Gaze').universal === true && after.find(u => u.id === '/F/Gaze').level === 3
      && JSON.stringify(clean) === JSON.stringify({ Madurai: { want: { 'Phoenix Talons': 3, 'Void Fuel': 1 }, unbind: ['Inner Gaze'] } });
  });

  T('Focus numbers: Guardian Break, Void Fuel, Void Strike, Inner Might and Energy Pulse are numbers from their words at the rank held, no longer words; the engines leave the new stats out of their own figures', () => {
    const A = window.PantheonAmp, way = (id, name, pol, ...ranks) => ({ uniqueName: '/F/' + id, name, polarity: pol, levelStats: ranks.map(r => ({ stats: [r] })) });
    const table = [way('Break', 'Guardian Break', 'AP_DEFENSE', 'When the Guardian Shell breaks, Warframe Shield Regeneration rate is increased by 90% and Regeneration Delay is reduced by 20%, for 6s.',
        'When the Guardian Shell breaks, Warframe Shield Regeneration rate is increased by 150% and Regeneration Delay is reduced by 80%, for 12s.'),
      way('Fuel', 'Void Fuel', 'AP_ATTACK', '40% Weapon Efficiency for Operator and Warframe while Void Strike is active.'),
      way('Strike', 'Void Strike', 'AP_ATTACK', 'First Ability consumes all energy to increase damage for 8s. Deal 10% additional damage for every percentage of energy consumed. 40s cooldown.'),
      way('Might', 'Inner Might', 'AP_POWER', 'Allows Abilities to be cast without using Energy or Shields but requires 60s to recharge.'),
      way('Pulse', 'Energy Pulse', 'AP_POWER', 'Energy pickups grant 50% additional Energy over 5s.')];
    const v = A.focusForWarframe(table, [{ id: '/F/Break', level: 1 }], 'Vazarin'), m = A.focusForWarframe(table, null, 'Madurai'), z = A.focusForWarframe(table, null, 'Zenurik');
    const get = (r, w, stat) => r.effects.find(e => e.way === w && e.stat === stat), near = (a, b) => Math.abs(a - b) < 1e-9;
    const row = window.PantheonFrameStats.baseStats({ name: 'Testframe', health: 100, shield: 100, armor: 100, power: 100 });
    const fs = window.PantheonFrameStats.build(row, { extra: v.effects.concat(z.effects), use: { [get(v, 'Guardian Break', 'shieldRegen').id]: true } }), fs0 = window.PantheonFrameStats.build(row, {});
    const ab = window.PantheonAbilities.buildStats({ extra: m.effects.concat(z.effects), use: Object.fromEntries(m.effects.concat(z.effects).map(e => [e.id, true])) });
    return near(get(v, 'Guardian Break', 'shieldRegen').value, 1.5) && near(get(v, 'Guardian Break', 'shieldDelay').value, -0.8) && /12 s/.test(get(v, 'Guardian Break', 'shieldRegen').note)
      && near(get(m, 'Void Fuel', 'ammoEfficiency').value, 0.4) && get(m, 'Void Strike', 'firstAbilityDamage').value === 10 && get(m, 'Void Strike', 'firstAbilityDamage').every === 40
      && get(z, 'Inner Might', 'freeCast').value === 60 && near(get(z, 'Energy Pulse', 'energyPickup').value, 0.5)
      && v.words.length === 0 && m.words.length === 0 && z.words.length === 0
      && JSON.stringify(fs.stats) === JSON.stringify(fs0.stats) && fs.regen.energy === fs0.regen.energy && ab.stats.strength === 1 && ab.stats.efficiency === 1;
  });

  T('Focus with an empty list (an account with nothing unlocked) counts nothing, and the tree reads it as an account (pale ways), not as "no account"', () => {
    const A = window.PantheonAmp, table = [{ uniqueName: '/F/Skin', name: 'Stone Skin', polarity: 'AP_WARD', levelStats: [{ stats: ['Increases Armor for Warframe and Operator by 200.'] }] }];
    const hadAcc = window.account, hadGf = window.gameFiles;
    try {
      window.gameFiles = { ExportUpgrades: { ExportFocusUpgrades: table } };
      window.account = { summary: { focus: { active: 'Unairu', points: [], ways: [] } } };
      const empty = focusTreeWays('Unairu');
      window.account = { summary: { focus: { active: 'Unairu', points: [], ways: null } } };
      const none = focusTreeWays('Unairu');
      return A.focusForWarframe(table, [], 'Unairu').effects.length === 0 && empty.account === true && none.account === false && empty.ways.get('stone skin').level === -1;
    } finally { window.account = hadAcc; window.gameFiles = hadGf; }
  });

  T('Focus plan on the tree: a planned rank shows as hollow marks, the plan box lists the steps and the Focus still to earn, and with "count my plans" the ways counted are the plan\'s', () => {
    const hadAcc = window.account, hadGf = window.gameFiles, hadState = JSON.stringify(focusPlanState);
    const table = [{ uniqueName: '/F/Talons', name: 'Phoenix Talons', polarity: 'AP_ATTACK', levelStats: [1, 2, 3, 4].map(n => ({ stats: ['Physical Damage and Operator Damage increased by ' + n * 10 + '%.'] })) },
      { uniqueName: '/F/Strike', name: 'Void Strike', polarity: 'AP_ATTACK', levelStats: [{}, {}, {}, {}].map(() => ({ stats: ['x'] })) }];
    try {
      window.gameFiles = { ExportUpgrades: { ExportFocusUpgrades: table } };
      window.account = { summary: { mr: 0, focus: { active: 'Madurai', points: [{ school: 'Madurai', points: 30000 }], ways: [{ id: '/F/Talons', level: 0 }] }, operator: { artifacts: [] } } };
      focusPlanState.plans = { Madurai: { want: { 'Phoenix Talons': 2, 'Void Strike': 0 }, unbind: [] } }; focusPlanState.count = false; focusPlanState.asked = true;
      const tree = focusTreeScreen('Madurai', { plan: true }), node = tree.querySelector('[data-way="Phoenix Talons"]');
      const box = focusPlanBox('Madurai', null), status = box.querySelector('[data-focus-plan-steps]');
      // Ranks 2 and 3 of Phoenix Talons (50,000 + 105,000) and Void Strike rank 1 (60,000): 215,000; 185,000 to earn at 250,000 a day.
      const off = focusWaysCounted(table, window.account.summary.focus.ways, 'Madurai');
      focusPlanState.count = true;
      const on = focusWaysCounted(table, window.account.summary.focus.ways, 'Madurai');
      return node.querySelectorAll('.ft-marks i.on').length === 1 && node.querySelectorAll('.ft-marks i.plan').length === 2 && node.classList.contains('ft-planned')
        && status.getAttribute('data-focus-plan-steps') === '3' && /215,000 Focus/.test(status.textContent) && /185,000 more to earn, about 1 day/.test(status.textContent)
        && off.length === 1 && off[0].level === 0 && on.find(u => u.id === '/F/Talons').level === 2 && on.some(u => u.id === '/F/Strike') && focusPlanCounting('Madurai') && !focusPlanCounting('Zenurik');
    } finally {
      window.account = hadAcc; window.gameFiles = hadGf;
      const s = JSON.parse(hadState); focusPlanState.plans = s.plans; focusPlanState.count = s.count; focusPlanState.asked = s.asked; focusPlanState.touched = s.touched;
    }
  });
})(window.PantheonTest);
