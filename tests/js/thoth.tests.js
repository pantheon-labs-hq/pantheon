// Tests for Thoth's scales (app/js/engine/thoth.js), the build audit (feature F3).
'use strict';

(function (T) {
  const W = window.PantheonWeapon, A = window.PantheonThoth;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  const mod = (name, stats, extra) => Object.assign({ name, compatName: 'Rifle', levelStats: [{ stats }] }, extra || {});
  const braton = { name: 'Braton', uniqueName: '/Lotus/Weapons/Tenno/Rifle/Rifle', damagePerShot: [7.9200001, 7.9200001, 8.1599998, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 24, criticalChance: 0.12, criticalMultiplier: 1.6, procChance: 0.060000002, fireRate: 8.75, productCategory: 'LongGuns', magazineSize: 45, reloadTime: 2, multishot: 1 };
  const serration = mod('Serration', ['+165% Damage']);
  const baneCorpus = mod('Bane of Corpus', ['x1.3 Damage to Corpus']);
  const galvChamber = mod('Galvanized Chamber', ['+80% Multishot', 'On Kill:\r\n+30% Multishot for 20s. Stacks up to 5x.']);
  const velocity = mod('Terminal Velocity', ['+60% Projectile Speed'], { isUtility: true });
  const target = { faction: 'Grineer', health: 1000, shield: 0, armor: 0 };
  const damageTypes = { Types: { Slash: { Negatives: ['Grineer'] }, Puncture: { Positives: ['Grineer'] }, Impact: {} } };
  const evaluate = b => { const r = W.computeWeapon(b); const v = W.versusTarget(r, target, damageTypes, 0); return { dps: (target.health + target.shield) / v.ttk, result: r, versus: v }; };
  const statsOf = s => { const fx = W.modEffects(s.mod, s.rank); return fx.always.concat(...fx.conditional.map(c => c.effects)).map(e => e.stat); };
  const info = { target: { name: 'Lancer', faction: 'Grineer' }, damageTypes, typeMultiplier: W.typeMultiplier, isUtility: m => !!m.isUtility, statsOf, hasTrigger: s => W.modEffects(s.mod, s.rank).conditional.some(c => c.effects.length),
    calm: b => Object.assign({}, b, { frameArcanes: [], conditions: Object.assign({}, b.conditions, { galvanizedStacks: 0, arcaneStacks: 0, comboMultiplier: 1 }) }) };
  const build = mods => ({ weapon: braton, mods: mods.concat(new Array(8 - mods.length).fill(null)).map(m => m ? { mod: m, rank: 0 } : null), conditions: {} });

  T('Thoth: a Bane for the wrong faction adds nothing and is flagged', () => {
    const a = A.audit(build([serration, baneCorpus]), evaluate, info);
    const bane = a.slots.find(s => /Bane of Corpus/.test(s.label)), ser = a.slots.find(s => /Serration/.test(s.label));
    return near(bane.share, 0, 1e-9) && ser.share > 0.5 && a.findings.some(f => f.level === 'bad' && /Bane of Corpus/.test(f.text) && /adds nothing/.test(f.text));
  });
  T('Thoth: what a slot adds is the build with it minus the build without it', () => {
    const a = A.audit(build([serration]), evaluate, info);
    // With Serration 2.65x the damage; without it 1x: Serration is 1 - 1/2.65 of the damage.
    return near(a.slots[0].share, 1 - 1 / 2.65, 1e-6);
  });
  // (s54) Reload and magazine mods stood under "to fix", and some findings read
  // "lowers damage by 0%".
  T('Thoth: a reload or magazine mod is not a thing to fix when one enemy dies before a reload; a loss too small to show is not called a loss', () => {
    const hands = mod('Fast Hands', ['+30% Reload Speed']), mag = mod('Magazine Warp', ['+30% Magazine Capacity']);
    const a = A.audit(build([serration, hands, mag]), evaluate, info);
    const quiet = ['Fast Hands', 'Magazine Warp'].every(n => a.findings.some(f => f.level === 'info' && f.text.indexOf(n) === 0 && /reloading or magazine size/.test(f.text)) && !a.findings.some(f => f.level === 'bad' && f.text.indexOf(n) === 0));
    // Without a target the measure is burst DPS, and the old wording stays.
    const noTarget = A.audit(build([serration, hands]), b => ({ dps: W.computeWeapon(b).burstDps, result: W.computeWeapon(b) }), Object.assign({}, info, { target: null }));
    // A mod that takes a hair off the damage: 1 part in 10,000.
    const hair = mod('Hair', ['+1% Damage']), tiny = A.audit(build([serration, hair]), b => { const e = evaluate(b); return b.mods.some(s => s && s.mod === hair) ? { dps: e.dps * 0.9999 / (1 + 0.01 / 2.66), result: e.result } : e; }, info);
    return quiet && noTarget.findings.some(f => f.level === 'bad' && /^Fast Hands/.test(f.text)) && !tiny.findings.some(f => /lowers damage/.test(f.text)) && tiny.findings.some(f => f.level === 'bad' && /^Hair.*adds nothing/.test(f.text));
  });
  T('Thoth: utility mods are not flagged for adding no damage', () => {
    const a = A.audit(build([serration, velocity]), evaluate, info);
    return a.slots.find(s => /Terminal Velocity/.test(s.label)).utility && !a.findings.some(f => /Terminal Velocity/.test(f.text));
  });
  T('Thoth: a resisted damage type over 5% of the damage is named, and favoured ones too', () => {
    const a = A.audit(build([serration]), evaluate, info);
    return a.findings.some(f => f.level === 'warn' && /resists Slash/.test(f.text)) && a.findings.some(f => f.level === 'good' && /Puncture/.test(f.text)) &&
      A.audit(build([serration]), evaluate, Object.assign({}, info, { damageTypes: { Types: { Slash: {}, Puncture: { Positives: ['Grineer'] }, Impact: {}, Corrosive: { Positives: ['Grineer'] } } } })).findings.some(f => /also weak to Corrosive/.test(f.text));
  });
  T('Thoth: empty slots are counted', () => A.audit(build([serration]), evaluate, info).findings.some(f => /7 of the 8 mod slots are empty/.test(f.text)));
  T('Thoth: the same mod twice is flagged', () => A.audit(build([serration, serration]), evaluate, info).findings.some(f => f.level === 'bad' && /Serration is equipped 2 times/.test(f.text)));
  T('Thoth: damage resting on stacks is shown (Galvanized Chamber at 5 stacks)', () => {
    const b = build([serration, galvChamber]); b.conditions = { galvanizedStacks: 5 };
    const a = A.audit(b, evaluate, info);
    // Multishot 1 + 0.8 + 1.5 = 3.3 with stacks, 1.8 without: 1 - 1.8 / 3.3 = 45.5% rests on the stacks.
    return a.findings.some(f => f.level === 'info' && /45\.5% of this damage relies on triggered effects/.test(f.text));
  });
  T('Thoth: a status-only mod is not called useless (status damage is not counted yet)', () => {
    const a = A.audit(build([serration, mod('Rifle Aptitude', ['+90% Status Chance'])]), evaluate, info);
    return a.findings.some(f => f.level === 'info' && /Rifle Aptitude/.test(f.text) && /does not count yet/.test(f.text)) && !a.findings.some(f => f.level === 'bad' && /Rifle Aptitude/.test(f.text));
  });
  T('Thoth: a mod whose damage needs a trigger that is not set is explained, not called useless', () => {
    const apt = mod('Galvanized Aptitude', ['+80% Status Chance', 'On Kill:\r\n+40% Direct Damage per Status Type affecting the target for 20s. Stacks up to 2x.']);
    const a = A.audit(build([serration, apt]), evaluate, info);
    return a.findings.some(f => f.level === 'info' && /Galvanized Aptitude/.test(f.text) && /triggered part/.test(f.text)) && !a.findings.some(f => f.level === 'bad' && /Galvanized Aptitude/.test(f.text));
  });
  T('Thoth: a mod that is partly about status is noted, not called useless, when its other part adds nothing', () => {
    const mixed = mod('Corpus Venom', ['x1.3 Damage to Corpus', '+90% Status Chance']);
    const a = A.audit(build([serration, mixed]), evaluate, info), f = a.findings.find(x => /Corpus Venom/.test(x.text));
    return !!f && f.level === 'info' && /does not count yet/.test(f.text);
  });
  T('Thoth: a combo or heavy-attack mod that adds nothing as set is explained, not called useless', () => {
    const rush = mod('Blood Rush', ['Reveals target on Minimap for 6s.']), blow = mod('Killing Blow', ['Reveals target on Minimap for 6s.']);
    const named = Object.assign({}, info, { statsOf: s => (s.mod === rush ? ['critChancePerCombo'] : s.mod === blow ? ['heavyDamage', 'windUp'] : info.statsOf(s)) });
    const a = A.audit(build([serration, rush, blow]), evaluate, named), r = a.findings.find(x => /Blood Rush/.test(x.text)), k = a.findings.find(x => /Killing Blow/.test(x.text));
    return !!r && r.level === 'info' && /combo counter/.test(r.text) && !!k && k.level === 'info' && /does not count yet/.test(k.text) && !a.findings.some(x => x.level === 'bad');
  });
  T('Thoth: a mod Pantheon reads no number from is noted, not called useless', () => {
    const reveal = mod('Bounty Hunter', ['Reveals target on Minimap for 6s.']);
    const a = A.audit(build([serration, reveal]), evaluate, info), f = a.findings.find(x => /Bounty Hunter/.test(x.text));
    return !!f && f.level === 'info' && /does not read as a number/.test(f.text) && !a.findings.some(x => x.level === 'bad' && /Bounty Hunter/.test(x.text));
  });
  T('Thoth: a Warframe config is looked over for what it lacks', () => {
    const m = (name, rank, top) => ({ name, rank, top });
    const full = { mods: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(n => m(n, 5, 5)), aura: m('Aura', 5, 5), exilus: m('X', 3, 3), arcanes: [m('Arc 1', 5, 5), m('Arc 2', 5, 5)], warnings: [] };
    const clean = A.frameAudit(full);
    const rough = A.frameAudit({ mods: [m('Vitality', 10, 10), m('Vitality', 4, 10), null, m('Flow', 2, 5)], aura: null, exilus: null, arcanes: [m('Arcane Grace', 3, 5), null], warnings: ['Arcane Barrier needs shields, and Inaros has none.', ''], missing: 2, notes: ['an aura not in this game data'] });
    const has = (lvl, re) => rough.findings.some(f => f.level === lvl && re.test(f.text));
    return clean.verdict === 'Nothing found to change.' && clean.findings.length === 0 && clean.fitted === 8 &&
      rough.bad === 2 && has('bad', /Vitality is fitted 2 times/) && has('bad', /2 mods of this config are no longer/) && has('warn', /needs shields/) && has('warn', /5 of the 8 mod slots are empty/) && has('warn', /No aura/) &&
      has('warn', /One arcane slot is empty/) && has('info', /Exilus slot is empty/) && has('info', /3 things are below top rank: Vitality \(4 of 10\), Flow \(2 of 5\), Arcane Grace \(3 of 5\)/) && has('info', /Not read: an aura/) &&
      rough.warn === 4 && rough.verdict === '2 things to fix, 4 to look at' && A.frameAudit(null).warn === 3;
  });
  T('Thoth: a clean build says nothing to fix', () => {
    const neutral = { Types: { Impact: {}, Puncture: {}, Slash: {} } };
    const ev = b => { const r = W.computeWeapon(b); const v = W.versusTarget(r, target, neutral, 0); return { dps: 1000 / v.ttk, result: r }; };
    const full = [serration, mod('Split Chamber', ['+90% Multishot']), mod('Point Strike', ['+150% Critical Chance']), mod('Vital Sense', ['+120% Critical Damage']),
      mod('Hellfire', ['+90% <DT_FIRE_COLOR>Heat']), mod('Speed Trigger', ['+60% Fire Rate (x2 for Bows)']), mod('Infected Clip', ['+90% <DT_POISON_COLOR>Toxin']), mod('Rifle Aptitude', ['+90% Status Chance'])];
    const a = A.audit(build(full), ev, Object.assign({}, info, { damageTypes: neutral }));
    return !a.findings.some(f => f.level === 'bad') && /look at|Nothing found/.test(a.verdict);
  });

  // Weapon grades (s57): the owner's four measures.
  T('Thoth grades: the time to kill one is health over the ramped damage, graded on the TTK scale', () => {
    const g = A.weaponGrades({ hp: 100000, singleDps: 80000, crowdDps: 80000, size: 6, targets: 1, statusShare: 0 });
    return near(g.single.ttk, 1.25) && g.single.grade === 'A' && A.weaponGrades({ hp: 100000, singleDps: 250000 }).single.grade === 'S' && A.weaponGrades({ hp: 100000, singleDps: 1000 }).single.grade === 'F';
  });
  T('Thoth grades: a group is cleared at the crowd rate, size x one enemy\'s health over the crowd damage', () => {
    const g = A.weaponGrades({ hp: 100000, singleDps: 50000, crowdDps: 200000, size: 6, targets: 4 });
    return near(g.group.seconds, 3) && near(g.group.perEnemy, 0.5) && g.group.grade === 'S' && near(g.reach.gain, 4) && g.reach.grade === 'S';
  });
  T('Thoth grades: one enemy hit per attack is an F for reach; boundaries fall to the better letter', () => {
    return A.weaponGrades({ hp: 1, singleDps: 1, targets: 1 }).reach.grade === 'F' && A.weaponGrades({ hp: 1, singleDps: 1, targets: 1.15 }).reach.grade === 'D'
      && A.weaponGrades({ hp: 100, singleDps: 100 }).single.grade === 'S' && A.weaponGrades({ hp: 300, singleDps: 100 }).single.grade === 'A' && A.weaponGrades({ hp: 100, singleDps: 1 }).single.grade === 'F';
  });
  T('Thoth grades: the split names direct hits, mixed and status, and no damage gives no TTK', () => {
    const z = A.weaponGrades({ hp: 1000, singleDps: 0 });
    return A.statusWord(0.1) === 'Direct hits' && A.statusWord(0.5) === 'Mixed' && A.statusWord(0.8) === 'Status' && z.single.ttk === null && z.single.grade === '—' && near(A.weaponGrades({ statusShare: 0.3 }).split.direct, 0.7);
  });
})(window.PantheonTest);
// (2026-12-19, polish pass 3) Thoth's times: seconds under a minute, then minutes, then hours.
(function (T) {
  T('Thoth: a time to kill reads "33 min" or "5.6 h", not "2,001 s"', () => {
    const A = window.PantheonThoth;
    return [4.254, 38.4, 186, 2001, 20009].map(A.span).join('|') === '4.25 s|38 s|3.1 min|33 min|5.6 h' && A.span(null) === '\u2014';
  });
})(window.PantheonTest);
