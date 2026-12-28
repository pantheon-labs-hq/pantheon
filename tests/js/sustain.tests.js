// Tests for the energy and sustain sweep (app/js/engine/sustain.js, plan 20 step 2c, s41). The texts are Digital
// Extremes' own levelStats lines (game data 2026-10-28) and the Archon shard and invigoration values are the WARFRAME
// Wiki's; the ability table is made up, shaped like app/data/wiki/abilities.json.
'use strict';

(function (T) {
  const S = window.PantheonSustain;
  const one = (text, meta) => S.read([].concat(text), Object.assign({ name: 'Test', kind: 'mod' }, meta || {}));
  const g0 = e => e.gives[0];

  T('sustain: Arcane Energize: 150 energy on Energy Orb pickup, 60% chance, 15 s cooldown, for you and allies; settled', () => {
    const e = one(['On Energy Pickup:\r\n60% chance to replenish 150 Energy to self and allies within 15m\r\n15s cooldown\r\n+1 Arcane Revive', '+1 Arcane Revive'], { kind: 'arcane' })[0];
    return g0(e).resource === 'energy' && g0(e).amount === 150 && g0(e).unit === 'flat' && e.trigger.key === 'energy-pickup' && e.trigger.general &&
      e.chance === 60 && e.cooldown === 15 && e.scope === 'squad' && e.settled;
  });
  T('sustain: Universal Fallout: 6% chance of a Universal Orb when abilities inflict Radiation (not a general trigger)', () => {
    const e = one(['Each Radiation Status Effect inflicted on enemies by Abilities gives a 6% chance to drop a Universal Orb on enemy death.\r\n+1 Arcane Revive'], { kind: 'arcane' })[0];
    return g0(e).resource === 'orb' && g0(e).orb === 'universal' && g0(e).amount === 6 && e.trigger.key === 'status-ability' && e.trigger.detail === 'Radiation' && !e.trigger.general;
  });
  T('sustain: Equilibrium both ways, Energy Siphon a second for the squad, Rage converts health damage, Archon Stretch +2 energy a second from Electricity abilities', () => {
    const eq = one('Health pickups give +110% Energy. Energy pickups give +110% Health.')[0];
    const sip = one('Squad receives +0.6 Energy Regen/s', { kind: 'aura' })[0];
    const rage = one('Convert +40% of Damage on Health to Energy. Without Shields, ally Overguard imitates Health.')[0];
    const st = one(['+45% Ability Range', 'Abilities that deal <DT_ELECTRICITY_COLOR>Electricity Damage restore +2 Energy/s over 5s.'])[0];
    return eq.gives.length === 2 && eq.gives[0].resource === 'energy' && eq.gives[1].resource === 'health' && eq.gives[0].amount === 110 &&
      g0(sip).amount === 0.6 && g0(sip).unit === 'per-second' && sip.scope === 'squad' && sip.trigger.key === 'always' &&
      g0(rage).unit === 'convert' && g0(rage).amount === 40 && rage.trigger.key === 'health-damaged' &&
      g0(st).unit === 'per-second' && g0(st).amount === 2 && st.trigger.key === 'ability-damage' && st.trigger.detail === 'Electricity';
  });
  T('sustain: not sustain: capacity (+100% Health), shield recharge, distances ("within 30m" is not 30 health), enemy auras', () => {
    const none = ['+100% Health', '+90% Shield Recharge', 'Enemies lose -18% Armor', '+100% Maximum Energy is filled on Spawn'].every(t => one(t).length === 0);
    const repair = one(['On Void Mode:\r\nHeal Warframes within 30m by 25% Health/s.'], { kind: 'arcane' })[0];
    return none && g0(repair).amount === 25 && g0(repair).unit === 'percent-max' && repair.trigger.key === 'operator';
  });
  T('sustain: Combat Discipline gives allies only; Arcane Blessing +24 health per pickup up to 50 stacks; Arcane Grace 6% a second at a 9% chance when hit', () => {
    const cd = one(['You lose <LOWER_IS_BETTER>10 Health on kill\r\nSquadmates gain 20 Health on kill'], { kind: 'aura' });
    const bl = one(['On Health Pickup:\r\n+24 Max Health. Stacks up to 50x.\r\n+1 Arcane Revive'], { kind: 'arcane' })[0];
    const gr = one(['On Health Damaged:\r\n9% chance for +6% Health Regeneration/s for 9s\r\n+1 Arcane Revive'], { kind: 'arcane' })[0];
    return cd.length === 1 && cd[0].scope === 'allies' && g0(cd[0]).amount === 20 && bl.stacks === 50 && g0(bl).amount === 24 && bl.trigger.key === 'health-pickup' &&
      g0(gr).amount === 6 && gr.chance === 9 && gr.duration === 9 && gr.trigger.key === 'health-damaged';
  });
  T('sustain: an augment works while its ability is up; a passive with no amount is kept for checking by hand', () => {
    const aug = one(['Molt Augment: After casting Molt, Saryn regenerates 50 Health/s for 10s.'], { kind: 'augment', frame: 'Saryn' })[0];
    const pas = S.read(['Allies in Affinity Range gain 50% of Trinity\'s Max Energy.'], { name: 'Trinity passive', kind: 'passive', frame: 'Trinity' });
    return g0(aug).amount === 50 && g0(aug).unit === 'per-second' && aug.trigger.key === 'cast' && pas.length === 1 && !pas[0].settled && pas[0].why.length > 0;
  });

  // A made-up kit: Testframe (Radiation and a channelled heal), Swordframe (an exalted sword with no Radiation).
  const table = {
    frames: {
      Testframe: { type: 'Warframe', abilities: ['Glow', 'Mend', 'Siphon', 'Rest'], passive: 'Allies near Testframe regenerate health.' },
      Swordframe: { type: 'Warframe', abilities: ['Blade'], passive: '' }
    },
    abilities: {
      Glow: { frame: 'Testframe', key: 1, cost: 25, stats: [{ field: 'strength', scalesWith: 'strength', values: [100, 200, 300, 400], damageTypes: ['Radiation'], label: 'damage' }] },
      Mend: { frame: 'Testframe', key: 2, cost: 50, channelled: true, categories: ['Healing'], stats: [
        { field: 'misc', scalesWith: 'strength', values: [10, 20, 30, 40], unit: '', label: 'health per second' },
        { field: 'misc', scalesWith: 'range', values: [10, 12, 14, 16], unit: 'm', label: 'healing radius' },
        { field: 'misc', scalesWith: 'strength', values: [500], unit: '', label: 'decoy health' }] },
      Siphon: { frame: 'Testframe', key: 3, cost: 25, categories: ['Energy Restoration'], stats: [{ field: 'misc', scalesWith: 'strength', values: [5, 10, 15, 20], unit: '', label: 'energy per kill' }] },
      Rest: { frame: 'Testframe', key: 4, cost: 100, stats: [] },
      Blade: { frame: 'Swordframe', key: 1, cost: 25, exalted: ['Test Blade'], stats: [] },
      Nourish: { frame: 'Grendel', key: 1, cost: 50, subsumable: true, stats: [{ field: 'misc', scalesWith: 'strength', values: [600, 700, 800, 1000], unit: '', label: 'self heal on cast' }] }
    },
    weapons: { 'Test Blade': { attacks: [{ name: 'Swing', damage: { Slash: 100, Impact: 50 } }] } }
  };
  T('sustain: ability rows: heal a second counted, radius and decoy health left out; energy per kill set off by the ability\'s kills; a category with no row is listed unsettled', () => {
    const mend = S.fromAbility(Object.assign({ name: 'Mend' }, table.abilities.Mend), { name: 'Mend' });
    const sip = S.fromAbility(Object.assign({ name: 'Siphon' }, table.abilities.Siphon), { name: 'Siphon' });
    const bare = S.fromAbility({ name: 'Bare', frame: 'Testframe', categories: ['Healing'], stats: [] }, { name: 'Bare' });
    return mend.length === 1 && g0(mend[0]).unit === 'per-second' && g0(mend[0]).amount === 40 && mend[0].settled &&
      sip.length === 1 && g0(sip[0]).resource === 'energy' && sip[0].trigger.key === 'kill' && bare.length === 1 && !bare[0].settled;
  });
  T('sustain: Universal Fallout counts for a kit whose abilities deal Radiation, not for an exalted sword without it, and does once the sword is modded for Radiation', () => {
    const uf = one(['Each Radiation Status Effect inflicted on enemies by Abilities gives a 6% chance to drop a Universal Orb on enemy death.\r\n+1 Arcane Revive'], { kind: 'arcane', name: 'Arcane Universal Fallout' });
    const run = (frame, extra) => S.forBuild(uf, S.kitTriggers(Object.assign({ table, frame }, extra || {})), { table, frame, arcanes: ['Arcane Universal Fallout'] });
    const a = run('Testframe'), b = run('Swordframe'), c = run('Swordframe', { exaltedStatuses: ['Radiation'] });
    return a.counted.length === 1 && /Radiation/.test(a.counted[0].why) && b.counted.length === 0 && b.notMet.length === 1 && c.counted.length === 1;
  });
  T('sustain: a build counts its kit, its Helminth ability, its shards and invigoration; Arcane Intention needs a channelled ability; another frame\'s augment is left out', () => {
    const entries = [].concat(
      S.fromAbility(Object.assign({ name: 'Mend' }, table.abilities.Mend), { name: 'Mend' }),
      S.fromAbility(Object.assign({ name: 'Nourish' }, table.abilities.Nourish), { name: 'Nourish' }),
      one(['Gain +250 Max Health per active channeled ability.', '+1 Arcane Revive'], { kind: 'arcane', name: 'Arcane Intention' }),
      one(['Molt Augment: After casting Molt, Saryn regenerates 50 Health/s for 10s.'], { kind: 'augment', name: 'Regenerative Molt', frame: 'Saryn' }),
      S.SHARDS, S.INVIGORATIONS);
    const build = { table, frame: 'Testframe', helminth: { ability: 'Nourish', slot: 4 }, arcanes: ['Arcane Intention'], mods: ['Regenerative Molt'], shards: [{ colour: 'Azure' }, { colour: 'Emerald' }], invigorations: ['+2 Energy Regen'] };
    const met = S.kitTriggers({ table, frame: 'Testframe', helminth: { ability: 'Nourish', slot: 4 } });
    const r = S.forBuild(entries, met, build), names = r.counted.map(x => x.entry.name);
    const noChannel = S.forBuild(entries, S.kitTriggers({ table, frame: 'Swordframe' }), Object.assign({}, build, { frame: 'Swordframe', helminth: null }));
    return ['Mend', 'Nourish', 'Arcane Intention', 'Helminth invigoration: +2 Energy Regen/s'].every(n => names.includes(n)) && names.some(n => /^Azure/.test(n)) &&
      r.notMet.some(x => /Emerald/.test(x.entry.name) && /Toxin/.test(x.why)) && r.notMet.some(x => x.entry.name === 'Regenerative Molt') &&
      noChannel.notMet.some(x => x.entry.name === 'Arcane Intention') && met.keys.has('channelled');
  });
  T('sustain: an Archon shard counts by its own buff and not by its colour, every shard of a kind counts, and a tauforged one gives half as much again', () => {
    const met = S.kitTriggers({ table, frame: 'Testframe' }), of = shards => S.forBuild(S.SHARDS, met, { table, frame: 'Testframe', shards }), all = r => r.counted.concat(r.notMet).map(x => x.entry);
    const others = [['Violet', 'Melee Critical Damage'], ['Violet', 'Primary Electricity Damage'], ['Violet', 'Ability Damage on Electricity'], ['Topaz', 'Secondary Critical Chance on Heat kills'], ['Topaz', 'Ability Damage on Radiation'], ['Emerald', 'Toxin Status Damage'], ['Emerald', 'Corrosive Status Stacks'], ['Azure', 'Energy Max']];
    const energy = shards => { const e = all(of(shards)); return e.length === 1 ? g0(e[0]).amount : null; };
    const v = tauforged => ({ colour: 'Violet', stat: 'Energy from Health pickups', tauforged });
    return others.every(([colour, stat]) => all(of([{ colour, stat }])).length === 0) && energy([v(false)]) === 20 && energy([v(true)]) === 30 && energy([v(false), v(true)]) === 50 &&
      energy([{ colour: 'Violet', stat: 'Equilibrium' }]) === 20 && energy([{ colour: 'Topaz', stat: 'Shields on Blast kills' }]) === 5 && energy([{ colour: 'Emerald', stat: 'Toxin Heal', tauforged: true }]) === 3 && g0(S.SHARDS[4]).amount === 20;
  });
  T('sustain: the wiki\'s shard and invigoration values: Azure +5 health a second (Tauforged 1.5x), Emerald +2 health per Toxin tick, +25 health and +2 energy a second invigorations', () => {
    const az = S.SHARDS.find(s => /Azure/.test(s.name)), em = S.SHARDS.find(s => /Emerald/.test(s.name));
    return g0(az).amount === 5 && az.tauforged === 1.5 && g0(em).amount === 2 && em.trigger.detail === 'Toxin' &&
      S.INVIGORATIONS.map(i => g0(i).amount).join(',') === '25,2';
  });
  T('sustain: the owner\'s list: what it gives in words, and every unsettled entry listed again with why', () => {
    const r = { entries: [].concat(one(['On Energy Pickup:\r\n60% chance to replenish 150 Energy to self and allies within 15m\r\n15s cooldown'], { kind: 'arcane', name: 'Arcane Energize' }),
      S.read(['Allies in Affinity Range gain 50% of Trinity\'s Max Energy.'], { name: 'Trinity passive', kind: 'passive', frame: 'Trinity' })) };
    const md = S.markdown(r, {});
    return /\| Arcane Energize \| \+150 energy \| Energy Orb picked up \| 60% chance, 15 s cooldown, you and allies \| yes \|/.test(md) &&
      /## Not settled/.test(md) && /Trinity passive \(passive\)/.test(md) && S.giveText({ resource: 'orb', orb: 'energy', amount: 10, unit: 'orb-chance' }) === '10% chance of an Energy Orb';
  });

  // ---- The hand-written kit list (sustain-kit.js, s42): the WARFRAME Wiki's own numbers, read 2026-11-25 ----
  const KIT = window.PantheonSustainKit;
  const kitOf = (kind, name) => KIT.find(k => k.match.kind === kind && ([].concat(k.match.name || []).includes(name) || [].concat(k.match.frame || []).includes(name)));
  // The wiki's passive texts as the frames table holds them, and two abilities the wiki files under a category with no
  // amount row (made-up rows, real names).
  const wikiTable = {
    frames: {
      Titania: { type: 'Warframe', abilities: ['Spellbind'], passive: 'Titania generates Health for herself and nearby allies every time she casts an Ability.' },
      'Titania Prime': { type: 'Warframe', abilities: ['Spellbind'], passive: 'Titania generates Health for herself and nearby allies every time she casts an Ability.' },
      Trinity: { type: 'Warframe', abilities: [], passive: 'Allies in Affinity Range gain 50% of Trinity\'s Max Energy as Health.' },
      Sirius: { type: 'Warframe', abilities: [], passive: 'Swapping between them grants 45% Ability Efficiency for the next 2 casts. When below 50 energy, Sirius & Orion will steal energy from each other.' }
    },
    abilities: {
      Spellbind: { frame: 'Titania', key: 1, cost: 25, stats: [] },
      'Light Verse': { frame: 'Dante', key: 2, cost: 25, categories: ['Healing'], description: 'Dante\'s vitalizing composition grants him and his allies Overguard and restores their Health.', stats: [] },
      Pull: { frame: 'Mag', key: 1, cost: 25, categories: ['Energy Restoration'], stats: [] }
    }
  };
  T('sustain kit: the sweep puts the wiki\'s numbers in place of what it couldn\'t settle: Titania (and Titania Prime) 4 health a second for 20 s on cast for the squad; Light Verse heals 20% of max health', () => {
    const r = S.sweep({}, wikiTable);
    const ti = r.entries.filter(e => e.kind === 'passive' && /^Titania/.test(e.frame));
    const lv = r.entries.find(e => e.name === 'Light Verse');
    return ti.length === 2 && ti.every(e => e.settled && e.kit && g0(e).amount === 4 && g0(e).unit === 'per-second' && e.duration === 20 && e.trigger.key === 'cast' && e.scope === 'squad') &&
      ti.some(e => e.frame === 'Titania Prime') && lv.settled && g0(lv).amount === 20 && g0(lv).unit === 'percent-max' && lv.scope === 'squad' && lv.page === 'Light Verse';
  });
  T('sustain kit: what the wiki shows restores nothing leaves the list with why (Pull\'s orb chance was removed; Trinity\'s passive is capacity); Sirius & Orion\'s energy sharing counts (owner, s42): back up to 50 when energy runs low; an open item stays unsettled with the wiki\'s facts', () => {
    const r = S.sweep({}, wikiTable);
    const pull = r.checked.find(c => c.entry.name === 'Pull'), tri = r.checked.find(c => c.entry.frame === 'Trinity');
    const sir = r.entries.find(e => e.frame === 'Sirius');
    const open = S.applyKit([{ id: 'p', name: 'X passive', kind: 'passive', frame: 'X', gives: [{ resource: 'energy', amount: null, unit: null }], settled: false }],
      [{ match: { kind: 'passive', frame: 'X' }, page: 'X/Abilities/Passive', open: 'the owner decides' }]);
    return pull && /taken out/.test(pull.why) && tri && /capacity/.test(tri.why) && !r.entries.some(e => e.name === 'Pull' || e.frame === 'Trinity') &&
      sir.settled && sir.kit && g0(sir).amount === 50 && sir.trigger.key === 'low-energy' && sir.trigger.general && r.unsettled.length === 0 &&
      !open.entries[0].settled && /checked on the wiki \(X\/Abilities\/Passive\): the owner decides/.test(open.entries[0].why[0]);
  });
  T('sustain kit: passives from their wiki pages: Octavia 1 energy a second for 30 s, Nekros 5 health per death within 10 m, Dagath 35% chance of +300% from orbs, Citrine 5 health a second up to 25, Harrow full energy at the start', () => {
    const oc = kitOf('passive', 'Octavia').entries[0], ne = kitOf('passive', 'Nekros').entries[0], da = kitOf('passive', 'Dagath').entries[0];
    const ci = kitOf('passive', 'Citrine').entries[0], ha = kitOf('passive', 'Harrow').entries[0];
    return g0(oc).amount === 1 && g0(oc).resource === 'energy' && oc.duration === 30 && oc.trigger.key === 'cast' && oc.scope === 'squad' &&
      g0(ne).amount === 5 && g0(ne).unit === 'flat' && ne.trigger.key === 'kill' && ne.trigger.general &&
      da.chance === 35 && da.gives.every(g => g.amount === 300 && g.unit === 'percent') && da.trigger.general &&
      g0(ci).amount === 5 && g0(ci).upTo === 25 && ci.scope === 'squad' && g0(ha).amount === 100 && g0(ha).unit === 'percent-max' && ha.trigger.key === 'spawn';
  });
  T('sustain kit: abilities from their wiki pages: Bloodletting 40% of max energy, Condemn 150 shields per enemy, Voracious Metastasis 50 energy to allies, Dispensary an Energy Orb every 6 s, Aegis Storm one every 8–18 s', () => {
    const bl = kitOf('ability', 'Bloodletting').entries[0], co = kitOf('ability', 'Condemn').entries[0], vm = kitOf('helminth', 'Voracious Metastasis').entries[0];
    const di = kitOf('ability', 'Dispensary').entries[0], ae = kitOf('ability', 'Aegis Storm').entries[0];
    return g0(bl).amount === 40 && g0(bl).unit === 'percent-max' && g0(co).amount === 150 && co.trigger.key === 'ability-hit' &&
      g0(vm).amount === 50 && vm.scope === 'allies' && di.interval === 6 && g0(di).orb === 'energy' && ae.interval.join('-') === '8-18';
  });
  T('sustain kit: mods from their wiki pages: Inner Might a free cast every 60 s, Lorak Tauron Strike Energy Orbs on Operator use, Duplex Bond 50% from its clones\' kills, Reinforced Bond feeds only the companion', () => {
    const fake = (kind, name, res) => ({ id: kind + ':' + name, name, kind, frame: null, gives: [{ resource: res, amount: null, unit: null }], trigger: { key: 'always' }, settled: false });
    const r = S.applyKit([fake('focus', 'Inner Might', 'energy'), fake('focus', 'Lorak Tauron Strike', 'orb'), fake('mod', 'Duplex Bond', 'orb'), fake('mod', 'Reinforced Bond', 'shield')], KIT);
    const im = r.entries.find(e => e.name === 'Inner Might'), lo = r.entries.find(e => e.name === 'Lorak Tauron Strike'), du = r.entries.find(e => e.name === 'Duplex Bond');
    return g0(im).unit === 'free-cast' && im.cooldown === 60 && lo.trigger.key === 'operator' && g0(lo).amount === 100 &&
      g0(du).amount === 50 && du.trigger.key === 'companion' && r.checked.length === 1 && r.checked[0].entry.name === 'Reinforced Bond';
  });
  T('sustain kit: a Titania build counts her passive (her casts meet it); another frame\'s build does not', () => {
    const r = S.sweep({}, wikiTable);
    const ti = r.entries.filter(e => e.frame === 'Titania');
    const mine = S.forBuild(ti, S.kitTriggers({ table: wikiTable, frame: 'Titania' }), { table: wikiTable, frame: 'Titania' });
    const other = S.forBuild(ti, S.kitTriggers({ table: wikiTable, frame: 'Trinity' }), { table: wikiTable, frame: 'Trinity' });
    return mine.counted.length === 1 && /costs energy/.test(mine.counted[0].why) && other.counted.length === 0;
  });
  T('sustain kit: every item names its wiki page and does one thing (entries, none or open); every entry gives an amount (or a free cast) and has a trigger the owner\'s list can word', () => {
    const md = S.markdown(S.sweep({}, wikiTable), {});
    return KIT.every(k => k.page && [k.entries, k.none, k.open].filter(Boolean).length === 1 && k.match && k.match.kind) &&
      KIT.filter(k => k.entries).every(k => k.entries.length && k.entries.every(e => e.text && e.trigger && e.trigger.key && S.triggerText(e.trigger) &&
        e.gives.every(g => g.resource && g.unit && (g.amount != null || g.unit === 'free-cast') && !/undefined/.test(S.giveText(g))))) &&
      /yes, by hand \(wiki: Titania\/Abilities\/Passive\)/.test(md) && /## Checked on the wiki: not a source/.test(md) && /\| Mag: Pull \(ability\) \|/.test(md);
  });

  // (s57, the owner: "Fix the mod set gap") Set bonuses, in the game's own words for each number of pieces.
  T('Sustain: a mod set\'s bonus is one entry for each number of pieces (Augur: 40% of energy spent to shields with one, 120% with three), and a build counts only the one for its pieces', () => {
    const set = '/Lotus/Upgrades/Mods/Sets/Augur/AugurSetMod';
    const files = { ExportUpgrades: { ExportUpgrades: [], ExportModSet: [
      { uniqueName: set, numUpgradesInSet: 6, stats: ['40% Energy spent on abilities is converted to Shields.', '80% Energy spent on abilities is converted to Shields.', '120% Energy spent on abilities is converted to Shields.'] },
      { uniqueName: '/Lotus/Upgrades/Mods/Sets/Umbra/UmbraSetMod', numUpgradesInSet: 3, buffSet: true, stats: ['Enhance mods in this set.'] }] } };
    const all = S.sweep(files, { abilities: {}, frames: {} }, { kit: [] }).entries.filter(e => e.kind === 'set');
    const three = all.find(e => e.pieces === 3), g = three && three.gives.find(x => x.resource === 'shield');
    const met = { keys: new Set(['energy-spent']), why: {}, statuses: new Set(), abilityStatuses: new Set() };   // (a kit that spends energy)
    const picked = S.forBuild(all, met, { sets: { [set]: 3 } }).counted.map(x => x.entry);
    return all.length === 3 && !all.some(e => /Umbra/.test(e.name)) && g && g.amount === 120 && g.unit === 'convert' && /Energy spent/i.test(g.from)
      && picked.length === 1 && picked[0].pieces === 3 && /Augur set bonus \(3 pieces\)/.test(picked[0].name);
  });
})(window.PantheonTest);
