// Tests for wave E round 4 (2026-12-18): the last Focus ways in words, the Tau combination's pick from the wiki's Tau
// page, the exclusive mod pairs checked one by one, the Helminth Charger's numbers outside its mods, the abilities that
// had no number and the weights of holding enemies still, the time each of two bodies is played (the owner's rule, A14)
// and a thrown weapon's heavy attack. Each against a number worked out by hand; every weapon, row and mod is made up in
// the shape of the game data or the wiki's tables.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('round 4: ' + name, fn);
  const W = window.PantheonWeapon, AMP = window.PantheonAmp, AM = window.PantheonAbilityMeasures, SV = window.PantheonSurvival;
  const CP = window.PantheonCompanion, FP = window.PantheonFramePlanner, D = window.PantheonDamage;
  const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);

  // ---- [10] Focus ways that were words only ----
  const way = (name, polarity, text) => ({ name, polarity, uniqueName: '/Test/Focus/' + name.replace(/\W/g, ''), levelStats: [{ stats: [text] }] });
  const naramon = [
    way('Lethal Levitation', 'AP_TACTIC', 'Additional 50% Weapon Damage per Lifted enemy attacked by Operator. Lasts for 60s, stacks up to 4x.'),
    way('Opening Slam', 'AP_TACTIC', 'Performing a Slam as Operator switches to Warframe and grants double Combo gain for 20s.'),
    way('Power Spike', 'AP_TACTIC', 'Melee Combo Counter now decays while out of combat by 5 every few seconds, instead of depleting completely.')];
  const vazarin = [
    way('Poise', 'AP_WARD', 'Gain immunity to slow, stagger, and knockdown effects for 40s after transferring between Operator or Warframe.'),
    way('Reinforced Return', 'AP_WARD', 'Warframe is invulnerable for 4s after Operator is downed. Tap <USE> as Operator falls to bring the Warframe to the Operator\'s location.'),
    way('Last Gasp', 'AP_WARD', 'Revive your Warframe by transferring to Operator and killing 3 enemies before 15s elapse and the Revive Meter begins to drain.'),
    way('PROTECTIVE SLING', 'AP_DEFENSE', 'Allies touched by Void Sling are granted immunity from damage for 5s and healed 60% over 5s for 10 energy cost.')];
  T('Lethal Levitation: +50% weapon damage a lifted enemy, 4 stacks = +200% on every weapon, beside the base damage mods (a buff to tick)', () => {
    const r = AMP.focusForWarframe(naramon, null, 'Naramon'), e = r.effects.find(x => x.way === 'Lethal Levitation');
    return e && e.target === 'weapon' && e.stat === 'damage' && e.how === 'base' && near(e.value, 2) && e.conditional === true && /4 lifted enemies/.test(e.note) && r.words.length === 0;
  });
  T('Opening Slam doubles the base combo gain for 20 s (melee); Power Spike: the combo drops 5 at a time out of combat', () => {
    const r = AMP.focusForWarframe(naramon, null, 'Naramon'), o = r.effects.find(x => x.way === 'Opening Slam'), p = r.effects.find(x => x.way === 'Power Spike');
    return o.stat === 'comboGain' && near(o.value, 1) && o.only === 'melee' && /20 s/.test(o.note) && p.stat === 'comboDecay' && p.value === 5 && p.always === true;
  });
  T('Vazarin and Unairu: Poise 40 s, Reinforced Return 4 s invulnerable, Last Gasp 3 kills in 15 s, Protective Sling 5 s (spelt in capitals in the data); none left in words', () => {
    const v = AMP.focusForWarframe(vazarin, null, 'Vazarin'), u = AMP.focusForWarframe(vazarin, null, 'Unairu'), all = v.effects.concat(u.effects), of = n => all.find(x => x.way === n);
    return of('Poise').value === 40 && of('Reinforced Return').value === 4 && of('Last Gasp').value === 3 && /15 s/.test(of('Last Gasp').note)
      && of('PROTECTIVE SLING').value === 5 && /60% over 5 s/.test(of('PROTECTIVE SLING').note) && v.words.length === 0 && u.words.length === 0;
  });

  // ---- [9] Tau: the physical type just before the Tau mod ----
  const pad = (a, n) => a.concat(new Array(Math.max(0, n - a.length)).fill(0));
  const gun = () => ({ name: 'Test Rifle', uniqueName: '/t/TauRifle', productCategory: 'LongGuns', damagePerShot: pad([16, 8, 8], 20), totalDamage: 32, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 1, magazineSize: 30, reloadTime: 2 });
  const m = (name, stats) => ({ name, uniqueName: '/Test/' + name.replace(/\W/g, ''), compatName: 'Rifle', levelStats: [{ stats }] });
  const rending = m('Test Rending', ['+90% <DT_SLASH_COLOR>Slash', '+110% <DT_PUNCTURE_COLOR>Puncture']), trauma = m('Test Trauma', ['+150% <DT_IMPACT_COLOR>Impact']);
  const sensate = m('Test Sensate', ['+90% <DT_SENTIENT_COLOR>Tau Damage']);
  const fit = mods => W.computeWeapon({ weapon: gun(), mods: mods.map(x => x ? { mod: x, rank: 0 } : null), conditions: {} });
  T('Tau (the wiki\'s own example): Rending Strike (Slash then Puncture), a Tau mod, Heavy Trauma: the Puncture just before it makes Marrow, not an estimate', () => {
    const r = fit([rending, sensate, trauma]);
    return r.tauCombo && r.tauCombo.type === 'Marrow' && r.tauCombo.from === 'Puncture' && r.tauCombo.estimate === false && near(r.perType.Marrow, W.quantize(32 * 0.9, 32)) && !r.perType.Tau;
  });
  T('Tau: with no physical mod before it, the first after it decides (Bind from Heavy Trauma), and that case alone stays an estimate', () => {
    const r = fit([sensate, null, trauma, rending]);
    return r.tauCombo.type === 'Bind' && r.tauCombo.estimate === true && r.tauCombo.after === true && D.TAU_RULE.assumed.join() === 'pick after';
  });

  // ---- [15] Exclusive mod pairs, checked one by one against the wiki's table ----
  T('mod pairs: the eight the wiki\'s table has beyond the name rules hold without the table (Galvanized Chamber with Split Flights, Umbral Intensify with Precision Intensify...)', () => {
    const n = name => ({ name });
    const both = (a, b) => W.modConflicts([n(a), n(b)]).length === 1;
    return W.EXCLUSIVE_PAIRS.length === 23 && both('Galvanized Chamber', 'Split Flights') && both('Galvanized Steel', 'Sacrificial Steel') && both('Amalgam Ripkas True Steel', 'Sacrificial Steel')
      && both('Umbral Intensify', 'Precision Intensify') && both('Umbral Vitality', 'Parasitic Vitality') && both('Sacrificial Pressure', 'Amanata Pressure') && !both('Galvanized Chamber', 'Serration');
  });

  // ---- [20] The Helminth Charger ----
  T('Helminth Charger: 710/330/300 in the data, 720/340/400 with no mods as the game shows (+10/+10/+100 outside the mods); with +100% health, 710 x 2 + 10 = 1,430; Helios gets nothing', () => {
    const charger = { name: 'Helminth Charger', productCategory: 'KubrowPets', health: 710, shield: 330, armor: 300 };
    const vit = { name: 'Test Vitality', uniqueName: '/Test/Vit', compatName: 'Kubrow', levelStats: [{ stats: ['+100% Health'] }] };
    const a = CP.evaluate(charger, [], null).stats, b = CP.evaluate(charger, [{ mod: vit, rank: 0 }], null).stats, h = CP.evaluate({ name: 'Helios', productCategory: 'Sentinels', health: 560, shield: 250, armor: 80 }, [], null).stats;
    return near(a.health.value, 720) && near(a.shields.value, 340) && near(a.armor.value, 400) && near(b.health.value, 1430) && near(h.health.value, 560) && !h.health.outsideMods && CP.OUTSIDE_MODS['Helminth Charger'].estimate === true;
  });

  // ---- [17, 18] Abilities with no number, and the weights of holding enemies still ----
  const row = (field, label, values, unit, scalesWith) => ({ field, label, values, unit, scalesWith });
  const ab = (name, frame, description, stats) => AM.measure({ name, frame, key: 1, cost: 50, description, stats }, {}, {});
  const part = (r, p) => r.parts.find(x => x.part === p);
  T('Shadows of the Dead: 7 shadows at +150% damage = 17.5 fighters (x their damage); they lose 3% health a second (33 s), recast every 10 s: out all the time', () => {
    const r = ab('Shadows of the Dead', 'Nekros', 'Summon shadow versions of vanquished enemies to fight alongside you.', [row('energy', null, [100], '', 'efficiency'), row('strength', 'damage bonus', [25, 50, 75, 150], '%', 'strength'),
      row('duration', 'health decay per sec', [6, 5, 4, 3], '%', 'duration'), row('misc', 'shadow copies', [4, 5, 6, 7], '')]);
    const p = part(r, 'Allies that fight');
    return p && near(p.value, 17.5) && p.line === '7 shadows fight for you at +150% damage' && !r.parts.some(x => x.part === 'Weapon buffs');
  });
  T('Lethal Progeny: 3 Conculysts at x2.5 for 45 s, recast every 45 s = 7.5; Celestial Twin: one twin at x0.5 = 0.5', () => {
    const lp = ab('Lethal Progeny', 'Caliban', 'Summon Sentients to Caliban\'s side.', [row('energy', null, [50], '', 'efficiency'), row('strength', 'damage multiplier', [1, 1.5, 2, 2.5], 'x', 'strength'),
      row('duration', null, [30, 35, 40, 45], 's', 'duration'), row('misc', 'max Conculysts', [3], '')]);
    const ct = ab('Celestial Twin', 'Wukong', 'Wukong creates a twin to fight by his side.', [row('energy', null, [25], '', 'efficiency'), row('misc', 'damage multiplier', [0.5], 'x'), row('misc', 'mark damage multiplier', [3], 'x')]);
    return near(part(lp, 'Allies that fight').value, 7.5) && near(part(ct, 'Allies that fight').value, 0.5) && /x3 on a marked target/.test(part(ct, 'Allies that fight').line);
  });
  T('Teleport: x3 finisher damage (+200%); Ulfrun\'s Descent: its 200% "damage bonus on kill" is the lunge\'s, no weapon buff (it read as x3)', () => {
    const tp = ab('Teleport', 'Ash', 'Teleport to a target and perform a Finisher.', [row('energy', null, [25], '', 'efficiency'), row('strength', 'finisher damage', [125, 150, 175, 200], '%', 'strength'), row('range', null, [20, 45, 45, 60], 'm', 'range')]);
    const ud = ab('Ulfrun\'s Descent', 'Voruna', 'Voruna prepares brutal charges; attacks deal extra damage.', [row('energy', null, [100], '', 'efficiency'), row('misc', 'damage bonus on kill', [200], '%')]);
    const f = tp.parts.find(x => x.unit === 'x finisher damage');
    return f && near(f.value, 3) && !ud.parts.some(x => x.part === 'Weapon buffs');
  });
  T('holding enemies still, weighed: a sleep over 10 m for 8 s holds 0.02 x pi x 100 = 6.28 enemies, counted 0.75 = 4.71; a stun the same counts 1', () => {
    const stats = [row('energy', null, [25], '', 'efficiency'), row('range', null, [5, 6, 8, 10], 'm', 'range'), row('duration', null, [4, 5, 6, 8], 's', 'duration')];
    const sleep = part(ab('Test Sleep', 'Testframe', 'Puts enemies to sleep.', stats), 'Holding enemies still'), stun = part(ab('Test Stun', 'Testframe', 'Stuns enemies.', stats), 'Holding enemies still');
    return near(sleep.value, 0.02 * Math.PI * 100 * 0.75) && near(stun.value, 0.02 * Math.PI * 100) && AM.ccWeight('charm') === 1.25;
  });
  T('Rift Surge: a 5 m banish for 18 s, once every 25 s: 0.02 x pi x 25 = 1.571 enemies x 18/25 x 0.75 (a banish) = 0.848', () => {
    const r = ab('Rift Surge', 'Limbo', 'Surged enemies that leave the Rift perform a radial Banish.', [row('energy', null, [50], '', 'efficiency'), row('range', 'surge & transfer range', [25], 'm', 'range'),
      row('range', 'banish radius', [5], 'm', 'range'), row('duration', 'surge duration', [25], 's', 'duration'), row('duration', 'banish duration', [18], 's', 'duration')]);
    return near(part(r, 'Holding enemies still').value, 0.02 * Math.PI * 25 * 18 / 25 * 0.75);
  });
  T('Omamori: 10.5 charms (three dice, assumed), each 50% likely to turn a hit into a heal: 5.25 hits a cast in survival', () => {
    const table = { frames: { Koumei: { type: 'Warframe', abilities: ['Omamori'] } }, abilities: { Omamori: { frame: 'Koumei', key: 2, cost: 50, description: 'Charms that heal you instead.', stats: [row('misc', 'block chance', [50], '%')] } } };
    const b = SV.kitParts(table, 'Koumei', { strength: 1, duration: 1, range: 1, efficiency: 1 }, {}).blocks.find(x => x.name === 'Omamori');
    return b && near(b.hits, 5.25) && /assumed/.test(b.note);
  });

  // ---- A14: two bodies ----
  T('two bodies: Sevagoth at 0.1 kills a second fills the well in 75/0.5 = 150 s and the Shadow lasts 75/(1-0.5) = 150 s: 50%; at 0.15, 100 s and 300 s: 75%; at 0.2 it never runs dry', () => {
    const a = FP.bodyShare('Sevagoth'), b = FP.bodyShare('Sevagoth Prime', { killsPerSecond: 0.15 }), c = FP.bodyShare('Sevagoth', { killsPerSecond: 0.2 });
    return a.from === 'game' && near(a.share, 50) && near(a.fillSeconds, 150) && near(b.share, 75) && near(b.outSeconds, 300) && c.share === 100;
  });
  T('two bodies: Sirius & Orion (the game sets no time for either son) are half and half', () => {
    const s = FP.bodyShare('Sirius & Orion');
    return s.share === 50 && s.from === 'even';
  });

  // ---- [5] A thrown weapon's heavy attack ----
  T('a glaive\'s heavy attack is its recall explosion: 380 over a 105 normal hit = x3.62, a heavy attack with the combo (x3 at a 3x combo)', () => {
    W.useMeleeFacts({ data: { '/t/TestGlaive': { name: 'Testglaive', class: 'Glaive', base: 105, heavy: 0, slam: 210, heavySlam: 315, slide: 210 } } });
    W.useThrownHeavy({ data: { '/t/TestGlaive': { name: 'Testglaive', attacks: [{ name: 'Normal Attack', damage: { Impact: 15.75, Puncture: 15.75, Slash: 73.5 } }, { name: 'Throw', shotType: 'Thrown', damage: { Slash: 116 } },
      { name: 'Throw Recall Explosion', shotType: 'AoE', damage: { Blast: 380 }, falloff: { EndRange: 4.8, Reduction: 0 } }] } } });
    try {
      const f = W.meleeFacts({ uniqueName: '/t/TestGlaive', totalDamage: 105 });
      const w = { name: 'Testglaive', uniqueName: '/t/TestGlaive', productCategory: 'Melee', damagePerShot: pad([15.75, 15.75, 73.5], 20), totalDamage: 105, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 1 };
      const r = W.computeWeapon({ weapon: w, mods: [], conditions: { comboMultiplier: 3 } });
      return near(f.heavy, 380 / 105) && f.heavyThrown === true && r.heavy && r.heavy.thrown === true && near(r.heavy.radius, 4.8) && near(r.heavy.perHit, r.perShot * 380 / 105 * 3, 1e-6 * r.perShot);
    } finally { W.useMeleeFacts({}); W.useThrownHeavy({}); }
  });
})(window.PantheonTest);
