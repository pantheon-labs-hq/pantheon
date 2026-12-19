// Info cards (app/js/infocards.js): what the cards work out, and the one card on the page (shown while a stat is
// pointed at, pages turned by their pips or Tab).
'use strict';
(function (T) {
  const I = window.PantheonInfo, near = (a, b) => Math.abs(a - b) < 1e-6;

  T('Info cards: a status chance is shared between the damage types a hit carries, largest first', () => {
    const s = I.statusByType(1.022, { Slash: 0.0176, Puncture: 0.268, Impact: 0.0714, Blast: 0.4286, Electricity: 0.2144 });
    return s.map(x => x.type).join() === 'Blast,Puncture,Electricity,Impact,Slash' && near(s[0].chance, 1.022 * 0.4286 * 100) && I.statusByType(0.5, { Heat: 0 }).length === 0;
  });
  T('Info cards: a critical chance is told as the game\'s tiers, each with its multiplier', () => {
    const low = I.critTiers(0.32, 2), mid = I.critTiers(1.54, 3), full = I.critTiers(2, 3);
    return low.map(t => t.tier).join() === 'no critical,yellow' && near(low[0].share, 0.68) && low[1].multiplier === 2 &&
      mid.map(t => t.tier).join() === 'yellow,orange' && near(mid[1].share, 0.54) && mid[0].multiplier === 3 && mid[1].multiplier === 5 &&
      full.length === 1 && full[0].tier === 'orange' && near(full[0].share, 1);
  });
  T('Info cards: the primary elements combine in six ways; a combined one names the pair it is made from', () =>
    I.combinations('Electricity').map(c => c[2]).join() === 'Radiation,Magnetic,Corrosive' && I.combinations('Blast').map(c => c[0] + '+' + c[1]).join() === 'Heat+Cold' &&
    I.combinations('Slash').length === 0 && I.COMBOS.length === 6 && ['Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Radiation', 'Gas', 'Magnetic', 'Viral', 'Corrosive'].every(t => I.STATUS[t]));
  T('Info cards: a damage type is strong and weak against the factions the wiki\'s table names', () => {
    const e = I.efficacy({ Types: { Blast: { Positives: ['Infested Deimos'], Negatives: ['Corpus Amalgam', 'Tenno Shield'] } } }, 'Blast');
    return e.length === 2 && e[0].faction === 'Infested Deimos' && e[0].multiplier === 1.5 && e[1].multiplier === 0.5 && I.efficacy({}, 'Blast').length === 0 && I.efficacy(null, 'Heat').length === 0;
  });
  T('Info cards: a melee weapon\'s damage cards speak of hits, a gun\'s of shots; one projectile is not "1 projectiles"', () => {
    const m = I.hitWords(true, 1), g = I.hitWords(false, 1), s = I.hitWords(false, 2.6);
    return m.hit[0] === 'Damage per hit' && !/shot|projectile/.test(m.hit.join(' ')) && !/firing/.test(m.second) && m.reloads === false &&
      g.hit[0] === 'Damage per shot' && / 1 projectile a shot$/.test(g.hit[1]) && g.reloads === true && /2\.6 projectiles a shot$/.test(s.hit[1]) && /firing/.test(s.second);
  });
  T('Info cards: a number is rounded as the game\'s Arsenal rounds it: an exact half goes to the even digit', () =>
    I.gameRound(1.25, 1) === 1.2 && I.gameRound(16.25, 1) === 16.2 && I.gameRound(1.75, 1) === 1.8 && I.gameRound(17.85, 1) === 17.9 && I.gameRound(1661.55, 1) === 1661.5 && I.gameRound(142.5, 0) === 142 && I.gameRound(143.5, 0) === 144 &&
    I.gameRound(4.8125, 1) === 4.8 && I.gameRound(7.36, 1) === 7.4 && I.gameRound(-1.25, 1) === -1.2 && I.gameRound(219.7, 1) === 219.7 && Number.isNaN(I.gameRound(NaN, 1)));
  T('Info cards: abilities cost 200% less the Efficiency, never under a quarter or over 175%', () =>
    near(I.costShare(1), 1) && near(I.costShare(0.45), 1.55) && near(I.costShare(1.9), 0.25) && near(I.costShare(0.1), 1.75));
  T('Info cards: rank bonuses are listed as the game lists them, without what the Warframe gains nothing of', () =>
    I.rankBonuses({ health: 100, shield: 100, armor: 0, energy: 50 }).join('|') === '+50 Base Energy|+100 Base Health|+100 Base Shield' && I.rankBonuses({ health: 200, shield: 0, armor: 100, energy: 0 }).join('|') === '+200 Base Health|+100 Base Armor' && I.rankBonuses(null).length === 0);
  T('Info cards: an ability number shows what the build made of it: a longer reach is better, a higher cost is not', () => {
    const range = I.abilityRow({ field: 'range', base: 60, value: 87, unit: 'm' }), cost = I.abilityRow({ field: 'energy', base: 25, value: 38.75 });
    const same = I.abilityRow({ field: 'misc', label: 'stun duration', base: 3, value: 3, unit: 's' });
    return range.label === 'Range' && range.changed && range.better === true && cost.label === 'Energy cost' && cost.better === false && same.label === 'Stun duration' && !same.changed && same.better === null &&
      I.plain('Controlled <DT_RADIATION_COLOR>Radiation, up to +|MAX|%.') === 'Controlled Radiation, up to +.';
  });
  T('Info cards: a number that starts low and grows (the healing and radius of a well of light) keeps both ends, each moved by the build', () => {
    const heal = I.abilityRow({ field: 'strength', label: 'heal rate', base: 25, baseMax: 55, value: 50, valueMax: 110 }), radius = I.abilityRow({ field: 'range', label: 'radius', base: 5, baseMax: 10, value: 5, valueMax: 10, unit: 'm' });
    const one = I.abilityRow({ field: 'range', base: 60, baseMax: 60, value: 87, valueMax: 87, unit: 'm' });
    return heal.base === 25 && heal.baseMax === 55 && heal.value === 50 && heal.valueMax === 110 && heal.changed && heal.better === true && radius.baseMax === 10 && radius.valueMax === 10 && !radius.changed &&
      one.baseMax === null && one.valueMax === null && one.changed;
  });
  T('Info card: shown while a stat is pointed at; a click on a page\'s pip or Tab turns the page; it leaves with the pointer', () => {
    const row = infoTip(el('div', {}, 'Electricity'), () => ({ title: 'ELECTRICITY', pages: [[el('p', {}, 'page one')], [el('p', {}, 'page two')]] }));
    const one = infoTip(el('div', {}, 'Status'), () => ({ title: 'STATUS', pages: [[el('p', {}, 'only')]] }));
    document.body.append(row, one);
    row.dispatchEvent(new MouseEvent('mouseenter'));
    const box = document.getElementById('infoCard'), open = !box.hidden && /page one/.test(box.textContent) && box.querySelectorAll('.info-pip').length === 2 && !!box.querySelector('.info-key');
    box.querySelectorAll('.info-pip')[1].click();
    const clicked = /page two/.test(box.textContent) && box.querySelectorAll('.info-pip')[1].classList.contains('on');
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab);
    const tabbed = /page one/.test(box.textContent) && tab.defaultPrevented;
    one.dispatchEvent(new MouseEvent('mouseenter'));
    const single = /only/.test(box.textContent) && box.querySelectorAll('.info-pip').length === 0 && !/null|undefined/.test(box.textContent);
    const tab2 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab2);
    infoCard.hide();
    const gone = box.hidden && !infoCard.isOpen();
    row.remove(); one.remove();
    return open && clicked && tabbed && single && !tab2.defaultPrevented && gone && row.classList.contains('has-info') && row.getAttribute('tabindex') === '0';
  });
  T('Info card: with the keyboard on a stat, the arrow keys turn the page and Tab is left alone', () => {
    const row = infoTip(el('div', {}, 'x'), () => ({ title: 'X', pages: [[el('p', {}, 'first')], [el('p', {}, 'second')]] }));
    document.body.append(row);
    row.dispatchEvent(new FocusEvent('focus'));
    const box = document.getElementById('infoCard');
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.dispatchEvent(tab);
    const still = /first/.test(box.textContent) && !tab.defaultPrevented;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const turned = /second/.test(box.textContent);
    row.dispatchEvent(new FocusEvent('blur'));
    const gone = box.hidden;
    row.remove();
    return still && turned && gone;
  });
  T('Info cards: an ability\'s card has its numbers with what the build makes of them, and a part for a fitted augment only', () => {
    const ability = { name: 'Mind Control', description: 'Nyx seizes control of a target\'s mind. <DT_RADIATION_COLOR>Radiation.', augments: ['Mind Freak'],
      stats: [{ field: 'energy', scalesWith: 'efficiency', values: [25], unit: '' }, { field: 'range', scalesWith: 'range', values: [20, 40, 50, 60], unit: 'm' }, { field: 'misc', scalesWith: null, values: [3], unit: 's', label: 'stun duration' }] };
    const stats = { strength: 2.14, duration: 1.55, range: 1.45, efficiency: 0.45 };
    const plainCard = abilityInfo({ ability, stats, augments: [] }), page = el('div', {}, ...plainCard.pages[0]);
    const aug = { name: 'Mind Freak', levelStats: [{ stats: ['Mind Control Augment: Damage is increased by 500%.'] }] };
    const withAug = el('div', {}, ...abilityInfo({ ability, stats, augments: [{ mod: aug, rank: 0 }] }).pages[0]);
    const rows = [...page.querySelectorAll('.info-stat')].map(r => r.textContent.replace(/\s+/g, ' '));
    return plainCard.title === 'MIND CONTROL' && /Max rank/.test(plainCard.sub) && rows.length === 3 && /Range\s*60 . 87m/.test(rows[1]) && !!page.querySelectorAll('.info-stat')[1].querySelector('.info-good') &&
      /Energy cost\s*25 . 38.75/.test(rows[0]) && !!page.querySelectorAll('.info-stat')[0].querySelector('.info-flat') && /Stun duration\s*3s/.test(rows[2]) &&
      !page.querySelector('.info-augment') && withAug.querySelector('.info-augment').textContent === 'Mind Freak' && /increased by 500 . 1,070%/.test(withAug.textContent.replace(/\s+/g, ' ')) && /Scaled by this build/.test(withAug.textContent) && !/DT_RADIATION/.test(page.textContent);
  });
  T('Shields: Fast Deflection, Vigilante Vigor and Fortitude give the game\'s own card (250 shields: 96.2 a second after 0.2 s, safe for 1.1 s)', () => {
    const S = window.PantheonSurvival, m = (name, stats) => ({ mod: { name, levelStats: [{ stats }] }, rank: 0 });
    const sm = S.shieldMods([m('Fast Deflection', ['+90% Shield Recharge', '-45% Shield Recharge Delay']), m('Vigilante Vigor', ['+60% Shield Recharge', '-30% Shield Recharge Delay']), m('Fortitude', ['+40% Chance to Resist Knockdown', '+100% Shield Recharge']),
      m('Steel Fiber', ['+100% Armor']), { arcane: { name: 'Made up', levelStats: [{ stats: ['On Shield Break:\r\n+500% Shield Recharge for 5s'] }] }, rank: 0 }]);
    const re = S.shieldRecharge(250, sm.rechargeBonus, sm.delayReduction), gate = S.shieldGate(250, {});
    const capped = S.shieldMods([m('A', ['-45% Shield Recharge Delay']), m('B', ['-45% Shield Recharge Delay'])]), cat = S.shieldMods([m('Catalyzing Shields', ['x0.20 Max Shield Capacity', '1.33s Full Shield Gate immunity duration'])]);
    return near(sm.rechargeBonus, 2.5) && near(sm.delayReduction, 0.75) && sm.sources.length === 3 && !sm.catalyzing && near(re.perSecond, 96.25) && I.cut1(re.perSecond) === 96.2 && I.cut1(re.delayPartial) === 0.2 && I.cut1(gate) === 1.1 &&
      near(capped.delayReduction, 0.8) && cat.catalyzing && cat.sources.length === 0 && I.cut1(0.25) === 0.2 && I.cut1(1) === 1;
  });
  T('Health: effective health is told step by step (armour, shields, ability reduction, Overguard), and with Adaptation at full', () => {
    const S = window.PantheonSurvival, sv = S.evaluate({ health: 600, shield: 300, armor: 300 }, { reduction: [{ name: 'x', value: 0.5 }], overguard: [{ amount: 1000 }] }, {});
    const plain = I.ehpLayers(sv, null), by = k => (plain.find(l => l.key === k) || {}).value, ad = I.ehpLayers(sv, { perStack: 0.1, cap: 0.9, seconds: 20, hits: 9 });
    const bare = I.ehpLayers(S.evaluate({ health: 500, shield: 0, armor: 0 }, {}, {}), null);
    return plain.map(l => l.key).join() === 'health,armor,shields,reduction,overguard' && by('health') === 600 && by('armor') === 1200 && by('shields') === 1800 && by('reduction') === 3600 && by('overguard') === 4600 &&
      near(ad[ad.length - 1].value, 3600 * 10 + 1000) && ad[ad.length - 1].key === 'adaptation' && bare.map(l => l.value).join() === '500,500,500,500';
  });
  T('Adaptation: its step, time and most are read from the mod at its rank; nine hits of one damage type reach the 90%', () => {
    const mod = { name: 'Adaptation', levelStats: [{ stats: ['When Damaged:\r\n+5% Resistance to that Damage Type for 10s. Stacks up to 90%.'] }, { stats: ['When Damaged:\r\n+10% Resistance to that Damage Type for 20s. Stacks up to 90%.'] }] };
    const top = I.adaptationOf([{ mod: { name: 'Vitality' }, rank: 0 }, { mod, rank: 1 }]), low = I.adaptationOf([{ mod, rank: 0 }]);
    return near(top.perStack, 0.1) && near(top.cap, 0.9) && top.seconds === 20 && top.hits === 9 && near(low.perStack, 0.05) && low.seconds === 10 && low.hits === 18 && I.adaptationOf([{ mod: { name: 'Vitality' }, rank: 0 }]) === null;
  });
  T('Health regeneration: an aura on the build, the Warframe\'s own passive and its shards are listed; another Warframe\'s passive and a mod not fitted are not', () => {
    const give = n => [{ resource: 'health', amount: n, unit: 'per-second', rate: true }];
    const entries = [{ kind: 'aura', name: 'Rejuvenation', gives: give(3) }, { kind: 'passive', frame: 'Citrine', name: 'Citrine passive', gives: give(5), condition: 'rises with Health Orbs' },
      { kind: 'passive', frame: 'Nidus', name: 'Nidus passive', gives: give(20) }, { kind: 'mod', name: 'Not Fitted', gives: give(9) }, { kind: 'mod', name: 'Flow', gives: [{ resource: 'energy', amount: 1, unit: 'per-second' }] },
      { kind: 'shard', name: 'Azure Archon Shard', gives: give(5) }];
    const r = I.regenSources({ entries, frame: 'Citrine', names: ['Rejuvenation', 'Flow'], base: 7.5 });
    // A passive that grows over the mission (Citrine: 5, to 25) is always on and counted as a range; an ability's healing is not in the sum.
    entries[1].gives[0].upTo = 25; entries.push({ kind: 'ability', frame: 'Citrine', name: 'Made-up heal', gives: give(40) });
    const r2 = I.regenSources({ entries, frame: 'Citrine', names: ['Rejuvenation', 'Flow'], base: 7.5 }), t = I.regenTotal(r2), t0 = I.regenTotal(r);
    return r.map(x => x.name + ':' + x.perSecond).join() === 'Archon shards and invigoration:7.5,Rejuvenation:3,Citrine (passive):5' && r[2].condition === 'rises with Health Orbs' && I.regenSources({ entries: [], frame: 'Nyx', names: [], base: 0 }).length === 0 &&
      r2[2].most === 25 && r2[2].always && r2[3].name === 'Made-up heal' && !r2[3].always && near(t.start, 15.5) && near(t.most, 35.5) && near(t0.start, 15.5) && near(t0.most, 15.5);
  });
  T('Weapon Archon shards: the ones for this kind of weapon are offered; a counted one adds like a mod, a Tauforged one half as much again', () => {
    const W = window.PantheonWeapon, rifle = { productCategory: 'LongGuns' }, sword = { productCategory: 'Melee' }, pistol = { productCategory: 'Pistols' };
    const forRifle = W.shardsFor(rifle).map(x => x.colour + ' ' + x.stat), a = W.shardSum([{ colour: 'Crimson', stat: 'Primary Status Chance', tauforged: true }, null, { colour: 'Crimson', stat: 'Primary Status Chance' }, { colour: 'Violet', stat: 'Primary Electricity Damage' }, { colour: 'Crimson', stat: 'Melee Critical Damage' }], rifle);
    const m = W.shardSum([{ colour: 'Crimson', stat: 'Melee Critical Damage' }, { colour: 'Violet', stat: 'Melee Critical Damage' }], sword);
    const braton = { name: 'B', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.2, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const with1 = W.computeWeapon({ weapon: braton, mods: [], extraSum: W.shardSum([{ colour: 'Crimson', stat: 'Primary Status Chance' }], braton).sum });
    return forRifle.includes('Crimson Primary Status Chance') && !forRifle.includes('Crimson Melee Critical Damage') && forRifle.includes('Emerald Toxin Status Damage') && W.shardsFor(pistol).some(x => x.stat === 'Secondary Critical Chance') &&
      // (s58) The Violet one now counts (+30% and +10% for each of the 4 Crimson/Violet shards = 70% Electricity); the
      // melee one does nothing for a rifle and is listed apart.
      near(a.sum.statusChance, 0.625) && a.counted.length === 3 && a.notCounted.length === 0 && a.elsewhere.length === 1 && near(a.sum.shardElements.Electricity, 0.7) &&
      near(m.sum.critDamage, 0.5) && near(with1.statusChance, 0.25) && Object.keys(W.shardSum([], rifle).sum).length === 0;
  });
  T('Weapon Archon shards (s58, wiki Archon Shard): Violet Electricity grows with Crimson/Azure/Violet shards and combines with the mods; Violet melee doubles over 500 energy; Topaz counts when triggered; exalted weapons take them', () => {
    const W = window.PantheonWeapon, sword = { productCategory: 'Melee' };
    const vm = [{ colour: 'Violet', stat: 'Melee Critical Damage' }];
    // Doubled only over 500 max energy (501 and up); a Tauforged one 37.5%, doubled 75%; unknown energy: not doubled.
    const at500 = W.shardSum(vm, sword, { maxEnergy: 500 }).sum.critDamage, at501 = W.shardSum(vm, sword, { maxEnergy: 501 }).sum.critDamage;
    const tau = W.shardSum([{ colour: 'Violet', stat: 'Melee Critical Damage', tauforged: true }], sword, { maxEnergy: 700 }).sum.critDamage, unknown = W.shardSum(vm, sword);
    // Electricity: one Violet and two Azure = 30% + 3 x 10% = 60%; a Tauforged Violet alone = 45% + 15% = 60%; Amber and Emerald don't count.
    const braton = { name: 'B', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.2, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const three = [{ colour: 'Violet', stat: 'Primary Electricity Damage' }, { colour: 'Azure', stat: 'Armor' }, { colour: 'Azure', stat: 'Max Health' }, { colour: 'Amber', stat: 'Casting Speed' }];
    const e3 = W.shardSum(three, braton), eT = W.shardSum([{ colour: 'Violet', stat: 'Primary Electricity Damage', tauforged: true }, { colour: 'Emerald', stat: 'Toxin Status Damage' }], braton);
    // On the Braton (30 damage): 60% Electricity = 18 Electricity; with a +90% Cold mod first, Cold 27 and Electricity 18 make Magnetic 45.
    const r = W.computeWeapon({ weapon: braton, mods: [], extraSum: e3.sum });
    const cold = { name: 'Cold mod', compatName: 'Rifle', levelStats: [{ stats: ['+90% <DT_FREEZE_COLOR>Cold'] }] };
    const rc = W.computeWeapon({ weapon: braton, mods: [{ mod: cold, rank: 0 }], extraSum: e3.sum });
    // Topaz: up to +50% secondary critical chance, counted only with triggered effects on (and never in the arsenal's view).
    const pistol = { name: 'P', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.2, fireRate: 5, productCategory: 'Pistols', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const tz = W.shardSum([{ colour: 'Topaz', stat: 'Secondary Critical Chance on Heat kills' }], pistol).sum;
    const off = W.computeWeapon({ weapon: pistol, mods: [], extraSum: tz }), on = W.computeWeapon({ weapon: pistol, mods: [], extraSum: tz, conditions: { triggered: true } });
    // An exalted weapon's record takes its wiki slot's category, so the secondary shards reach Regulators.
    const reg = window.PantheonAbilities.exaltedWeapon({ weapons: {} }, [{ uniqueName: '/Made/Up/Regulators', name: 'Regulators', totalDamage: 10 }], { name: 'Regulators', id: '/Made/Up/Regulators', slot: 'Secondary' }).weapon;
    return near(at500, 0.25) && near(at501, 0.5) && near(tau, 0.75) && near(unknown.sum.critDamage, 0.25) && /not known/.test(unknown.counted[0].words) &&
      near(e3.sum.shardElements.Electricity, 0.6) && e3.elsewhere.length === 3 && near(eT.sum.shardElements.Electricity, 0.6) && eT.notCounted.length === 1 &&
      // (the arsenal's 1/32 steps of the base damage move these by under a point)
      Math.abs((r.perType.Electricity || 0) - 18) < 1 && Math.abs((rc.perType.Magnetic || 0) - 45) < 1.5 && !(rc.perType.Electricity > 0) &&
      near(off.critChance, 0.2) && near(on.critChance, 0.3) && W.shardsFor(reg).some(x => x.stat === 'Secondary Critical Chance');
  });
  T('Build grid: Archon shard slots are a row of five that says so (drawn as hexagons in a V), with a title when one is given', () => {
    const g = buildGrid({ kind: 'gun', mods: [], shards: [null, { colour: 'Crimson', stat: 'x' }, null, null, null], shardsTitle: 'Archon shards on your Warframe', onSlot: () => {} });
    const row = g.querySelector('.bg-row-shards');
    return row.classList.contains('bg-shards-5') && row.querySelectorAll('.bg-slot').length === 5 && g.querySelector('.bg-shards-title').textContent === 'Archon shards on your Warframe' && !/null/.test(g.textContent) &&
      !row.children[0].classList.contains('bg-selected') && row.children[0].classList.contains('bg-empty') && !row.children[1].classList.contains('bg-empty') && !buildGrid({ kind: 'gun', mods: [], shards: [] }).querySelector('.bg-row-shards');
  });
  T('Fittings and evolutions: the Reactor or Catalyst is the first thing listed; the first evolution is the form, with its own card', () => {
    const on = fittingsStrip({ features: ['Catalyst/Reactor'], forma: 0, polarity: [] }, 'warframe'), off = fittingsStrip({ features: [], forma: 0, polarity: [] }, 'primary');
    const gun = evolutionInfo({ tier: 1, weapon: 'Braton', melee: false, hasFormStats: true }), blade = evolutionInfo({ tier: 1, weapon: 'Skana', melee: true, form: { entry: '6x combo, then a heavy attack', seconds: 180, extra: 'stuns enemies' } });
    const two = evolutionInfo({ tier: 2, perk: null });
    const text = c => el('div', {}, ...c.pages[0]).textContent;
    return /Reactor fitted/.test(on.firstChild.title) && !on.firstChild.classList.contains('fit-off') && /No Orokin Catalyst/.test(off.firstChild.title) && off.firstChild.classList.contains('fit-off') &&
      gun.title === 'EVOLUTION I' && /Headshots charge it/.test(text(gun)) && /Incarnon Form/.test(text(gun)) && /6x combo/.test(text(blade)) && /180/.test(text(blade)) && /Stuns enemies/.test(text(blade)) &&
      two.title === 'EVOLUTION II' && two.sub === 'Not chosen' && passiveGlyph().querySelectorAll('path').length === 2;
  });
  T('Info cards show both ends: the arsenal number and "(all on: N)" where every conditional of the config moves it; one number where it does not', () => {
    const text = c => el('div', {}, ...c.pages[0]).textContent.replace(/\s+/g, ' ');
    const attack = { statusChance: 0.2, statusWeights: { Slash: 0.5, Heat: 0.5 }, critChance: 0.16, critMultiplier: 2, avgCrit: 1.16, fireRate: 7.5, magazine: 50,
      full: { statusChance: 0.4, statusWeights: { Slash: 0.5, Heat: 0.5 }, critChance: 0.61, critMultiplier: 2, avgCrit: 1.61, fireRate: 7.5, magazine: 50 } };
    const crit = text(weaponStatInfo('critChance', { label: 'Critical chance', value: 16, full: 61 }, { attack })), status = text(weaponStatInfo('statusChance', { label: 'Status chance', value: 20, full: 40 }, { attack }));
    const total = text(weaponStatInfo('damage', { label: 'Total damage', value: 317.2, full: 2073.8 }, { attack })), same = text(weaponStatInfo('multishot', { label: 'Multishot', value: 1.8, full: 1.8 }, { attack }));
    const S = window.PantheonSurvival, stats = { health: 740, shield: 555, armor: 480, energy: 150, sprint: 1 }, statsOn = { health: 740, shield: 555, armor: 1380, energy: 150, sprint: 1 };
    const ctx = { stats, ability: { strength: 1.3, duration: 1, range: 1, efficiency: 1 }, survival: S.evaluate(stats, {}, {}), frame: 'Rhino', regen: [],
      on: { stats: statsOn, ability: { strength: 1.8, duration: 1, range: 1, efficiency: 1 }, survival: S.evaluate(statsOn, {}, {}) } };
    const armor = text(frameStatInfo('armor', ctx)), strength = text(frameStatInfo('strength', ctx)), health = text(frameStatInfo('health', ctx)), range = text(frameStatInfo('range', ctx));
    const plain = text(frameStatInfo('armor', Object.assign({}, ctx, { on: null })));
    const ability = { name: 'Roar', description: 'x', stats: [{ field: 'strength', scalesWith: 'strength', values: [50], unit: '%', label: 'damage bonus' }, { field: 'range', scalesWith: 'range', values: [25], unit: 'm' }] };
    const ab = text(abilityInfo({ ability, stats: ctx.ability, statsOn: ctx.on.ability, augments: [] })), abPlain = text(abilityInfo({ ability, stats: ctx.ability, augments: [] }));
    return /Arsenal: 16%/.test(crit) && /All on: 61%/.test(crit) && /x1\.16 \(all on: 1\.61\)/.test(crit) && /Slash: 10% \(all on: 20%\)/.test(status) && /317\.2 \(all on: 2,073\.8\)/.test(total) &&
      !/all on/i.test(same) && /cut by 62% \(all on: 82%\)/.test(armor) && /130% \(all on: 180%\)/.test(strength) && /With armour ?1,924 \(all on: 4,144\)/.test(health) && !/all on/i.test(range) && !/all on/i.test(plain) &&
      /65% \(all on: 90%\)/.test(ab) && /Range ?25m/.test(ab) && !/all on/i.test(abPlain) && /First number: the arsenal/.test(armor) && !/First number/.test(plain);
  });
  T('Info cards say what adds to a number, at both ends: a weapon stat from its sources, a Warframe stat from the stat engines\' own lists', () => {
    const text = nodes => el('div', {}, ...nodes).textContent.replace(/\s+/g, ' ');
    const attack = { statusChance: 0.2, statusWeights: { Slash: 1 }, critChance: 0.16, critMultiplier: 2, avgCrit: 1.16, fireRate: 7.5, magazine: 50 };
    const w = weaponStatInfo('critChance', { label: 'Critical chance', unit: '%', value: 16, full: 61 }, { attack, sources: () => [{ name: 'Point Strike', arsenal: 12, full: 12 }, { name: 'Arcane Avenger (Warframe arcane)', arsenal: 0, full: 45 }] });
    const wt = text(w.pages[0]), none = text(weaponStatInfo('reload', { label: 'Reload', unit: 's', value: 2, full: 2 }, { attack, sources: () => [] }).pages[0]);
    const dt = text(damageTypeInfo('Heat', { value: 83.5, full: 297.7, sources: () => [{ name: 'Hellfire', arsenal: 83.5, full: 297.7 }] }).pages[0]);
    const src = (id, name, stat, how, value, conditional, counted) => ({ id, name, stat, how, value, conditional, counted });
    const ctx = { stats: { health: 740, shield: 555, armor: 480, energy: 150, sprint: 1 }, ability: { strength: 1.3, duration: 1, range: 1, efficiency: 1 }, survival: window.PantheonSurvival.evaluate({ health: 740, shield: 555, armor: 480 }, {}, {}), frame: 'Rhino', regen: [],
      sources: { base: { health: 370, shield: 555, armor: 240, energy: 150, sprint: 1 },
        frame: [src('a', 'Steel Fiber', 'armor', 'percent', 1, false, true), src('b', 'Arcane Guardian', 'armor', 'flat', 900, true, false), src('c', 'Vitality', 'health', 'percent', 1, false, true)],
        frameOn: [src('a', 'Steel Fiber', 'armor', 'percent', 1, false, true), src('b', 'Arcane Guardian', 'armor', 'flat', 900, true, true), src('c', 'Vitality', 'health', 'percent', 1, false, true)],
        ability: [src('d', 'Intensify', 'strength', undefined, 0.3, false, true)], abilityOn: [src('d', 'Intensify', 'strength', undefined, 0.3, false, true)] } };
    const armor = text(frameStatInfo('armor', ctx).pages[0]), strength = text(frameStatInfo('strength', ctx).pages[0]), energy = text(frameStatInfo('energy', ctx).pages[0]), health = text(frameStatInfo('health', ctx).pages[0]);
    return /What adds to it/.test(wt) && /Point Strike ?\+12% ?\+12%/.test(wt) && /Arcane Avenger \(Warframe arcane\) ?\u2014 ?\+45%/.test(wt) && /need not add up/.test(wt) && /Nothing fitted to this build changes it/.test(none) &&
      /This build: 83\.5 \(all on: 297\.7\) Heat damage a hit/.test(dt) && /Hellfire ?\+83\.5 ?\+297\.7/.test(dt) &&
      /At rank 30 without mods: 240/.test(armor) && /Steel Fiber ?\+100% ?\+100%/.test(armor) && /Arcane Guardian \(conditional\) ?\u2014 ?\+900/.test(armor) && !/Vitality/.test(armor) &&
      /Starts at 100%/.test(strength) && /Intensify ?\+30% ?\+30%/.test(strength) && /Nothing fitted to this build changes it/.test(energy) && /Vitality ?\+100% ?\+100%/.test(health);
  });
  T('Vigilante set: a share of the critical hits is one tier higher; a hit that is not critical is never raised', () => {
    const plain = I.critTiers(0.35, 4.4), one = I.critTiers(0.35, 4.4, 0.05), over = I.critTiers(1.2, 2, 0.3);
    const by = (list, t) => (list.find(x => x.tier === t) || { share: 0 }).share;
    return plain.length === 2 && near(by(one, 'no critical'), 0.65) && near(by(one, 'yellow'), 0.35 * 0.95) && near(by(one, 'orange'), 0.35 * 0.05) && near(one.reduce((a, x) => a + x.share, 0), 1) &&
      near(by(over, 'yellow'), 0.8 * 0.7) && near(by(over, 'orange'), 0.8 * 0.3 + 0.2 * 0.7) && near(by(over, 'red'), 0.2 * 0.3) && near(one.find(x => x.tier === 'orange').multiplier, 7.8);
  });
  T('Evolutions say all they do, as the wiki\'s page has it, with the weapon\'s own value in place of X', () => {
    const table = { variants: { 'Dera Incarnon Genesis': ['Dera', 'Dera Vandal'], Phenmor: [] }, text: { 'Dera Incarnon Genesis': {
      'Crimson Overture': { d: ['Increase Base Damage by +X.', 'On Kill: +25% Ammo Efficiency for 5s. Stacks up to 3x.'], v: ['X = 8', 'X = 6'] },
      'Elemental Balance': { d: ['Increase Base Status Chance by +X%'], v: ['X = 18%', 'X = 14%'] }, 'Deathtrap Trigger': { d: ['Increase Base Critical Damage Multiplier by +X'], v: ['X = 0.6x', 'X = 0.4x'] },
      'Swift Deliverance': { d: ['+50% Projectile Speed'], v: [] } }, Phenmor: { 'Odd One': { d: ['Gain +X damage'], v: ['X = 1', 'X = 2'] } } } };
    const of = (w, n) => I.evolutionLines(table, 'Dera Incarnon Genesis', w, n).join(' | ');
    return of('Dera Vandal', 'Crimson Overture') === 'Increase Base Damage by +6. | On Kill: +25% Ammo Efficiency for 5s. Stacks up to 3x.' && of('Dera', 'Crimson Overture').indexOf('+8.') > 0 &&
      of('Dera Vandal', 'Elemental Balance') === 'Increase Base Status Chance by +14%' && of('Dera Vandal', 'Deathtrap Trigger') === 'Increase Base Critical Damage Multiplier by +0.4x' && of('Dera', 'Swift Deliverance') === '+50% Projectile Speed' &&
      I.evolutionLines(table, 'Phenmor', 'Phenmor', 'Odd One').join(' | ') === 'Gain +X damage | X = 1; X = 2' && I.evolutionLines(table, 'Nowhere', 'x', 'y').length === 0 && I.evolutionLines(null, 'a', 'b', 'c').length === 0;
  });
  T('Augments: a percentage is scaled by Strength, seconds by Duration, metres by Range (Mind Freak at 214% Strength: 1,000% -> 2,140%)', () => {
    const parts = I.scaleAugment('Controlled target inflicts +1000% Damage and gains +25% Speed for 10s within 5m.', { strength: 2.14, duration: 1.5, range: 2, efficiency: 1 });
    const nums = parts.filter(x => x.value != null);
    return nums.length === 4 && near(nums[0].value, 2140) && nums[0].by === 'strength' && near(nums[1].value, 53.5) && near(nums[2].value, 15) && nums[2].by === 'duration' && near(nums[3].value, 10) && nums[3].by === 'range' &&
      parts[0].text === 'Controlled target inflicts +' && I.scaleAugment('No numbers here.', { strength: 2 }).length === 1 && I.scaleAugment('+50% more', {})[0].text === '+50% more';
  });
  window.PantheonTest('info cards (s53): a plain hover text becomes a card when pointed at; a long one is cut into pages at its sentences', () => {
    const P = window.infoPlainPages;
    const long = 'Counts mod effects that need you to be aiming. This is the second sentence, which is here to make the text long enough to need a page of its own when the size is small. A third one ends it.';
    const pages = P(long, 90);
    const node = document.createElement('span'); node.setAttribute('title', 'What the game shows. Nothing triggered.'); node.textContent = 'Arsenal';
    const icon = document.createElement('button'); icon.setAttribute('title', 'Take it out');
    document.body.append(node, icon);
    try {
      node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      // (2026-12-19) a card waits for the pointer to rest (none at once); the wait cut short here
      const early = !infoCard.isOpen();
      window.pantheonTipFlush();
      const open = early && infoCard.isOpen() && infoCard.anchor() === node, text = document.getElementById('infoCard').textContent;
      icon.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      window.pantheonTipFlush();
      return P('One line.').length === 1 && P('').length === 0 && pages.length === 3 && pages.join(' ') === long && pages.every(p => /[.!?]$/.test(p)) &&
        open && !node.hasAttribute('title') && node.dataset.tip === 'What the game shows. Nothing triggered.' && /Arsenal/.test(text) && /Nothing triggered/.test(text) &&
        icon.getAttribute('aria-label') === 'Take it out' && !icon.hasAttribute('title') && infoCard.anchor() === icon;
    } finally { infoCard.hide(); node.remove(); icon.remove(); }
  });
  // (2026-12-19, the owner: "There's too many hover info boxes, they need to be removed from places where they're too
  // redundant or get in the way of clicking on things.")
  window.PantheonTest('hover texts (2026-12-19, "too many hover info boxes"): a tip waits for the pointer to rest and a press puts it away; none that repeats the words shown, none in the taskbar\'s lists or the Start menu, none while a menu is open; what it said stays for a screen reader', () => {
    const made = [];
    const add = (tag, attrs, text, parent) => { const n = document.createElement(tag); Object.keys(attrs).forEach(k => n.setAttribute(k, attrs[k])); if (text) n.textContent = text; (parent || document.body).append(n); made.push(n); return n; };
    const over = n => { n.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); window.pantheonTipFlush(); return infoCard.isOpen() && infoCard.anchor() === n; };
    try {
      const why = add('span', { title: 'Capacity left of the total' }, '12 / 30');
      const waits = (() => { why.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return !infoCard.isOpen(); })();
      window.pantheonTipFlush();
      const shown = infoCard.isOpen() && infoCard.anchor() === why && why.getAttribute('aria-description') === 'Capacity left of the total';
      why.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const pressed = !infoCard.isOpen();
      // the pointer moved off before its time: no card
      const passed = add('span', { title: 'Passed over' }, 'x');
      passed.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      passed.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      window.pantheonTipFlush();
      const passedNone = !infoCard.isOpen();
      const same = add('button', { title: 'Vaulted' }, 'VAULTED');
      const sameNone = !over(same);
      const icon = add('button', { title: 'Notifications', 'aria-label': 'Notifications' }, '');
      const iconKept = over(icon); infoCard.hide();
      // (round 2, "There's still too many hover info boxes") a picture beside its own name has none; one alone keeps it
      const row = add('div', {}), pic = add('span', { role: 'img', title: 'Made-up Rifle' }, '', row);
      add('span', {}, 'Made-up Rifle', row);
      const grid = add('div', {}), lone = add('span', { role: 'img', title: 'Made-up Pistol' }, '', add('div', {}, '', grid));
      add('b', {}, '3', grid);
      const picNone = !over(pic) && pic.getAttribute('aria-label') === 'Made-up Rifle', loneKept = over(lone); infoCard.hide();
      const tasks = add('div', { id: 'deskTasks' }), task = add('button', { title: 'Hephaestus' }, 'H', tasks);
      const side = document.getElementById('sideMenu') || add('aside', { id: 'sideMenu', hidden: '' });
      const item = add('button', { title: 'Hephaestus (Greek). The smith of the gods.' }, 'Build', side);
      const barNone = !over(task) && !over(item);
      const menu = add('div', { class: 'desk-menu', role: 'menu' });
      const under = add('span', { title: 'Explained' }, 'y');
      const menuNone = !over(under);
      menu.remove();
      const afterMenu = over(under);
      return waits && shown && pressed && passedNone && sameNone && iconKept && picNone && loneKept && barNone && menuNone && afterMenu && PANTHEON_TIP_DELAY >= 500;
    } finally { infoCard.hide(); made.forEach(n => n.remove()); }
  });
})(window.PantheonTest);
