// Tests for ability critical hits (2026-12-20, weapon-coded abilities, the owner: "Account for that gap"): the crit
// data on weapon-coded.json's weapon damage abilities (from the Universal Weapon Bonuses page's table, rule C6), the
// average hit with crits, and the flat critical chance that reaches it.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); try { return x.status === 200 || x.status === 0 ? JSON.parse(x.responseText) : null; } catch (e) { return null; } };
  const wc = read('/data/wiki/weapon-coded.json');
  const row = n => ((wc && wc.rows) || []).find(r => r.ability === n && r.kind === 'weaponDamageAbility');

  T('ability crit data: every weapon damage ability has its crit from a page with the day read and a C6 tag; Deadman\'s Hand 0% at 1.0x (flat crit makes it crit), Enthrall 3% at 1.5x, Breach Surge 100% at 1.5x with no flat crit, Fireball and Final Stand cannot crit, Minelayer\'s parts differ; none that cannot crit takes flat crit', () => {
    if (!wc) return 'weapon-coded.json not read';
    const rows = wc.rows.filter(r => r.kind === 'weaponDamageAbility');
    const bad = rows.filter(r => !r.crit || !/^https:\/\/wiki\.warframe\.com\/w\//.test(r.crit.source || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.crit.read || '') || ['V', 'S', 'K', '?'].indexOf(r.crit.tag) < 0 ||
      (!r.crit.canCrit && (r.crit.flatCrit || r.takes.indexOf('flatCrit') >= 0)) || (r.crit.canCrit && !r.crit.parts && !(r.crit.multiplier >= 1)));
    const dh = row("Deadman's Hand").crit, en = row('Enthrall').crit, bs = row('Breach Surge').crit, ml = row('Minelayer').crit;
    return bad.length ? 'rows: ' + bad.map(r => r.ability).join(', ') :
      dh.chance === 0 && dh.multiplier === 1 && dh.flatCrit === true && en.chance === 0.03 && en.multiplier === 1.5 && bs.chance === 1 && bs.flatCrit === false &&
      row('Fireball').crit.canCrit === false && row('Final Stand').crit.canCrit === false && ml.parts.length === 2 && ml.chance === null && rows.length === 26;
  });

  const cov = (amount, on) => ({ id: 'Covenant|critChance', ability: 'Covenant', kind: 'critChance', how: 'critFlat', amount, on: on !== false });
  const avenger = (rank, on) => ({ name: 'Arcane Avenger', rank, on: on !== false });
  T('ability crits: the average hit is 1 + CC x (CD - 1); Enthrall (3% at 1.5x) with Arcane Avenger at rank 5 (+45%) is x1.24; with Covenant at its 50% too, 98% (x1.49); above 100% (made up, 50% at 2.0x, +95%) x2.45 at tier 1; Deadman\'s Hand (0% at 1.0x) with +45% stays x1 and says why; Breach Surge (100% at 1.5x) takes no flat crit (x1.5); Fireball cannot crit; Minelayer is not worked out; Avenger off or Covenant unticked count nothing', () => {
    const L = window.PantheonLoadout;
    if (!L || !L.abilityCrit || !wc) return 'not loaded';
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    const en = row('Enthrall').crit;
    const a = L.abilityCrit(en, [], [avenger(5)]), b = L.abilityCrit(en, [cov(0.5)], [avenger(5)]);
    const hi = L.abilityCrit({ chance: 0.5, multiplier: 2, canCrit: true, flatCrit: true }, [cov(0.5)], [avenger(5)]);
    const dh = L.abilityCrit(row("Deadman's Hand").crit, [], [avenger(5)]), bs = L.abilityCrit(row('Breach Surge').crit, [cov(0.5)], [avenger(5)]);
    const fb = L.abilityCrit(row('Fireball').crit, [cov(0.5)], [avenger(5)]), ml = L.abilityCrit(row('Minelayer').crit, [], [avenger(5)]);
    const off = L.abilityCrit(en, [cov(0.5, false)], [avenger(5, false)]);
    return near(a.factor, 1.24) && near(a.chance, 0.48) && a.used[0].ability === 'Arcane Avenger' && near(b.factor, 1.49) && b.used.length === 2 &&
      near(hi.factor, 2.45) && hi.tier === 1 && dh.factor === 1 && /1\.0x/.test(dh.note) && bs.factor === 1.5 && bs.used.length === 0 &&
      fb.canCrit === false && fb.factor === 1 && ml.modelled === false && /Tether-Flechette Orb 50% at 2\.0x/.test(ml.note) && near(off.factor, 1.015) && off.used.length === 0 &&
      near(L.abilityCrit(en, [], [avenger(0)]).used[0].amount, 0.075) && L.abilityCrit(null) === null;
  });

  T('ability crits on a measure: Enthrall\'s "Direct and area damage" part gets its damage a cast with crits (1,000 x 1.24 = 1,240 with Avenger at rank 5), its value and line unchanged; Fireball\'s measure gets crit (cannot) and no figure; an ability with no row comes back the same', () => {
    const M = window.PantheonAbilityMeasures;
    if (!M || !M.withCrits || !wc) return 'not loaded';
    const m = { name: 'x', parts: [{ spoke: 'Ability damage', part: 'Direct and area damage', value: 10, perCast: 1000, enemies: 1, line: 'About 1,000 damage a cast' }] };
    const r = M.withCrits(m, { name: 'Enthrall', frame: 'Revenant' }, [], wc, [avenger(5)]);
    const f = M.withCrits(m, { name: 'Fireball', frame: 'Ember' }, [], wc, [avenger(5)]);
    const none = M.withCrits(m, { name: 'Rhino Stomp', frame: 'Rhino' }, [], wc, [avenger(5)]);
    return Math.abs(r.parts[0].withCrits - 1240) < 1e-6 && r.parts[0].value === 10 && r.parts[0].line === m.parts[0].line && m.parts[0].withCrits === undefined &&
      f.crit.canCrit === false && f.parts[0].withCrits === undefined && none === m;
  });

  T('Warframe tab: the ability crit box shows Enthrall\'s damage a cast "with crits" with Arcane Avenger (rank 5, ticked active) counted and its wiki page, says Fireball cannot crit, and offers the Avenger tick; with no weapon-damage ability in the kit there is no box', () => {
    if (typeof frameAbilityCritBox !== 'function' || !wc || typeof frameForge === 'undefined') return 'not loaded';
    const t = read('/data/wiki/abilities.json');
    if (!t || !t.abilities || !t.abilities.Enthrall || !t.abilities.Fireball) return 'abilities.json not read';
    const ab = n => Object.assign({ name: n }, t.abilities[n]);
    const keep = { wiki: window.wiki, buffs: window.frameForgeAbilityBuffs, arcanes: frameForge.arcanes, on: frameForge.buffsOn };
    try {
      window.wiki = Object.assign({}, keep.wiki || {}, { weaponCoded: wc });
      window.frameForgeAbilityBuffs = () => [];
      frameForge.arcanes = [{ id: 'made-up-avenger', rank: 5 }, null];
      frameForge.buffsOn = { 'arcane|Arcane Avenger': true };
      const idx = { arcaneById: new Map([['made-up-avenger', { name: 'Arcane Avenger' }]]) }, stats = { strength: 1, duration: 1, range: 1, efficiency: 1 };
      const box = frameAbilityCritBox(idx, { id: 'f', name: 'Revenant' }, [{ ability: ab('Enthrall') }, { ability: ab('Fireball'), helminth: true }], stats, () => {});
      const none = frameAbilityCritBox(idx, { id: 'f', name: 'Rhino' }, [], stats, () => {});
      if (!box) return 'no box';
      const text = box.textContent, lis = [...box.querySelectorAll('li')].map(li => li.textContent);
      const en = lis.find(x => /^Enthrall:/.test(x)) || '', fb = lis.find(x => /^Fireball:/.test(x)) || '';
      return /damage a cast, with crits about [0-9,]+ /.test(en) && /3% at 1\.5x \+ Arcane Avenger 45% = 48%/.test(en) && /cannot land critical hits/.test(fb) &&
        box.querySelector('a[href="https://wiki.warframe.com/w/Universal_Weapon_Bonuses"]') && box.querySelector('input[aria-label="Count Arcane Avenger as active on ability crits"]').checked &&
        /Critical damage bonuses/.test(text) && none === null ? true : lis.join(' | ');
    } finally { window.wiki = keep.wiki; window.frameForgeAbilityBuffs = keep.buffs; frameForge.arcanes = keep.arcanes; frameForge.buffsOn = keep.on; }
  });

  T('planner score: Revenant\'s Enthrall hit counts its crits (3% at 1.5x: x1.015; with Arcane Avenger at rank 5 counted active, 48%: x1.24) and says so on its line; Avenger not active counts nothing extra; without weapon-coded data the kit is as before', () => {
    const M = window.PantheonAbilityMeasures;
    const t = read('/data/wiki/abilities.json');
    if (!M || !M.forKit || !wc || !t) return 'not loaded';
    const hit = r => { const m = (r.abilities || []).find(x => x.name === 'Enthrall'); return m && m.parts.find(p => p.spoke === 'Ability damage' && p.part === 'Direct and area damage'); };
    const base = { table: t, frame: 'Revenant', abilityStats: { strength: 1, duration: 1, range: 1, efficiency: 1 }, entries: [] };
    const none = hit(M.forKit(base)), own = hit(M.forKit(Object.assign({ weaponCoded: wc }, base)));
    const av = hit(M.forKit(Object.assign({ weaponCoded: wc, critArcanes: [avenger(5)] }, base))), off = hit(M.forKit(Object.assign({ weaponCoded: wc, critArcanes: [avenger(5, false)] }, base)));
    if (!none) return 'no Enthrall hit';
    const r = x => x.value / none.value;
    return Math.abs(r(own) - 1.015) < 1e-9 && Math.abs(r(av) - 1.24) < 1e-9 && /x1\.24 with crits/.test(av.line) && Math.abs(r(off) - 1.015) < 1e-9 && !/with crits/.test(none.line) ? true : [r(own), r(av), r(off)].join(' ');
  });

  T('planner context: the bench\'s Arcane Avenger, ticked active, reaches the planner (its name and rank) for the bench\'s Warframe only; unticked, or another Warframe, gives none', () => {
    if (typeof framePlannerCritArcanes !== 'function' || typeof frameForge === 'undefined') return 'not loaded';
    const keep = { id: frameForge.frameId, on: frameForge.buffsOn, arcanes: frameForge.arcanes, idx: window.buildForgeIndex };
    try {
      window.buildForgeIndex = () => ({ arcaneById: new Map([['made-up-avenger', { name: 'Arcane Avenger' }], ['made-up-other', { name: 'Arcane Grace' }]]) });
      frameForge.frameId = '/T/Revenant'; frameForge.arcanes = [{ id: 'made-up-avenger', rank: 3 }, { id: 'made-up-other', rank: 5 }];
      frameForge.buffsOn = { 'arcane|Arcane Avenger': true };
      const mine = framePlannerCritArcanes({ id: '/T/Revenant' }), other = framePlannerCritArcanes({ id: '/T/Rhino' });
      frameForge.buffsOn = {};
      const none = framePlannerCritArcanes({ id: '/T/Revenant' });
      return mine && mine.length === 1 && mine[0].name === 'Arcane Avenger' && mine[0].rank === 3 && other === null && none === null ? true : JSON.stringify([mine, other, none]);
    } finally { frameForge.frameId = keep.id; frameForge.buffsOn = keep.on; frameForge.arcanes = keep.arcanes; window.buildForgeIndex = keep.idx; }
  });
})(window.PantheonTest);
