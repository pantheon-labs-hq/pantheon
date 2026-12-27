// Shared building blocks (plan 22 step 2): which card a mod wears, what a card shows, the build grid's layout,
// sub-tab memory, and the charts kit's arithmetic. Mods here are shaped like DE's export entries.
'use strict';
(function (T) {
  const B = window.PantheonBlocks, K = window.PantheonCharts, P = window.PantheonPictures;
  const mod = (name, uniqueName, rarity, more) => Object.assign({ name, uniqueName, rarity, polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 5 }, more || {});
  const look = m => { const l = B.modLook(m); return l.look + '/' + (l.background || '-') + '/' + (l.header || '-'); };

  T('Mod card: the frame follows the rarity (Common bronze, Uncommon silver, Rare gold, Legendary legendary)', () =>
    look(mod('Redirection', '/Lotus/Upgrades/Mods/Warframe/AvatarShieldMaxMod', 'COMMON')) === 'bronze/bronze/-' &&
    look(mod('Serration', '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', 'UNCOMMON')) === 'silver/silver/-' &&
    look(mod('Split Chamber', '/Lotus/Upgrades/Mods/Rifle/WeaponFireIterationsMod', 'RARE')) === 'gold/gold/-' &&
    look(mod('Primed Flow', '/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert', 'LEGENDARY')) === 'legendary/legendary/-' &&
    B.modLook(mod('Thing', '/Lotus/Upgrades/Mods/X', 'ODD')).sure === false && look(mod('Thing', '/Lotus/Upgrades/Mods/X', 'ODD')) === 'bronze/bronze/-');
  T('Mod card: Primed mods wear the legendary frame even where the export says Rare (Primed Chamber)', () =>
    look(mod('Primed Chamber', '/Lotus/Upgrades/Mods/Rifle/Event/PrimedChamber', 'RARE')) === 'legendary/legendary/-');
  T('Mod card: Umbral and Sacrificial mods wear the legendary frame with the Umbra crest', () =>
    look(mod('Umbral Fiber', '/Lotus/Upgrades/Mods/Sets/Umbra/WarframeUmbraModB', 'LEGENDARY', { modSet: '/Lotus/Upgrades/Mods/Sets/Umbra/UmbraSetMod', polarity: 'AP_UMBRA' })) === 'legendary/legendary/umbra' &&
    look(mod('Sacrificial Steel', '/Lotus/Upgrades/Mods/Sets/Sacrifice/MeleeSacrificeModB', 'LEGENDARY', { modSet: '/Lotus/Upgrades/Mods/Sets/Sacrifice/SacrificeSetMod', polarity: 'AP_UMBRA' })) === 'legendary/legendary/umbra');
  T('Mod card: a set mod wears its rarity\'s frame with the set\'s crest (the Archon sets\' too, s57)', () =>
    look(mod('Vigilante Armaments', '/Lotus/Upgrades/Mods/Sets/Vigilante/PrimaryVigilanteArmamentsMod', 'COMMON', { modSet: '/Lotus/Upgrades/Mods/Sets/Vigilante/VigilanteSetMod' })) === 'bronze/bronze/vigilante' &&
    look(mod('Carnis Carapace', '/Lotus/Upgrades/Mods/Sets/Ashen/AshenCarapaceMod', 'UNCOMMON', { modSet: '/Lotus/Upgrades/Mods/Sets/Ashen/AshenSetMod' })) === 'silver/silver/ashen' &&
    look(mod('Augur Secrets', '/Lotus/Upgrades/Mods/Sets/Augur/WarframeAugurSecretsMod', 'RARE', { modSet: '/Lotus/Upgrades/Mods/Sets/Augur/AugurSetMod' })) === 'gold/gold/augur' &&
    look(mod('Nira\'s Hatred', '/Lotus/Upgrades/Mods/Sets/Nira/NiraHatredMod', 'RARE', { modSet: '/Lotus/Upgrades/Mods/Sets/Nira/NiraSetMod' })) === 'gold/gold/nira' &&
    B.HEADERS.every(h => P.modHeaderUrl(h)));
  // (s57, each kind seen in the game's Mods screen) Antique, Tome, the Parazon kinds and Railjack avionics wear frames
  // of their own; the cut-out ones are drawn whole (FULL_LOOKS) with their kind's label in the frame (FRAME_LABEL).
  T('Mod card: Antique, Tome, Requiem, antivirus, Potency and Railjack mods wear their own frames', () =>
    look(mod('Evir-Ti', '/Lotus/Upgrades/Mods/Antiques/X', 'COMMON')) === 'antiquecommon/-/-' &&
    look(mod('Da-Ren', '/Lotus/Upgrades/Mods/Antiques/Y', 'UNCOMMON')) === 'antiqueuncommon/-/-' &&
    look(mod('Empazu-Shol', '/Lotus/Upgrades/Mods/Antiques/Z', 'RARE')) === 'antiquerare/-/-' &&
    look(mod('Fass Canticle', '/Lotus/Upgrades/Grimoire/FassStrikeMod', 'RARE')) === 'tome/-/-' &&
    look(mod('Fass', '/Lotus/Upgrades/Mods/Immortal/ImmortalSixMod', 'RARE')) === 'requiem/-/-' &&
    look(mod('Anti-V', '/Lotus/Upgrades/Mods/Immortal/AntivirusSevenMod', 'RARE')) === 'antivirus/-/-' &&
    look(mod('Immuno Shield', '/Lotus/Upgrades/Mods/DataSpike/Potency/GainAntivirusOnUseMod', 'COMMON')) === 'potency/-/-' &&
    look(mod('Breach Quanta', '/Lotus/Upgrades/Mods/Railjack/Tactical/BreachRepair', 'COMMON')) === 'avionicbronze/bronze/-' &&
    look(mod('Artillery Cheap Shot', '/Lotus/Upgrades/Mods/Railjack/Gunnery/ZektiFreeSuperWeaponAmmo', 'RARE')) === 'avionicgold/gold/-' &&
    look(mod('Zid-An Asheir', '/Lotus/Upgrades/CosmeticEnhancers/Antiques/StatusChanceOnUltimateHit', 'RARE')) === 'gold/gold/-' &&
    B.FULL_LOOKS.every(l => P.modPartUrl(l, 'frame') && P.modPartUrl(l, 'frametop') && P.modPartUrl(l, 'framebottom')) &&
    ['avionicbronze', 'avionicsilver', 'avionicgold'].every(l => P.modPartUrl(l, 'frametop') && P.modPartUrl(l, 'framebottom')));
  T('Mod card: Archon, Galvanized, Amalgam, Peculiar and Riven mods are told by name or id, whatever their rarity', () =>
    look(mod('Archon Stretch', '/Lotus/Upgrades/Mods/Warframe/Kahl/KahlAvatarAbilityRangeMod', 'LEGENDARY')) === 'archon/-/-' &&
    look(mod('Galvanized Chamber', '/Lotus/Upgrades/Mods/Rifle/WeaponFireIterationsSPMod', 'RARE')) === 'galvanized/galvanized/-' &&
    look(mod('Amalgam Serration', '/Lotus/Upgrades/Mods/DualSource/Rifle/SerratedRushMod', 'RARE')) === 'amalgam/amalgam/-' &&
    look(mod('Peculiar Bloom', '/Lotus/Upgrades/CosmeticEnhancers/Peculiars/FlowerPowerMod', 'UNCOMMON')) === 'peculiar/silver/-' &&
    look(mod('Rifle Riven Mod', '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', 'COMMON')) === 'riven/legendary/-');
  T('Mod card: every look has its frame in the core set, and a background where it names one', () =>
    ['bronze', 'silver', 'gold', 'legendary', 'riven', 'galvanized', 'amalgam', 'peculiar', 'archon'].every(l => P.modPartUrl(l, 'frametop') && P.modPartUrl(l, 'framebottom')) &&
    B.OWN_BACKGROUND.every(l => P.modPartUrl(l, 'background')) && !!P.modPartUrl('archon', 'frame'));

  const serration = mod('Serration', '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', 'UNCOMMON', { fusionLimit: 10, compatName: 'Rifle', type: 'PRIMARY',
    levelStats: Array.from({ length: 11 }, (_, i) => ({ stats: ['+' + (15 * (i + 1)) + '% <DT_X>Damage'] })) });
  T('Mod card: shows the rank asked for (kept within the mod\'s ranks), DE\'s text for it without markup, and what it fits', () => {
    const m = B.modCardModel(serration, 7, {}), top = B.modCardModel(serration, 99, {}), low = B.modCardModel(serration, -3, {});
    return m.rank === 7 && m.maxRank === 10 && m.lines.join('|') === '+120% Damage' && m.compat === 'RIFLE' && m.name === 'Serration' && m.polarity === 'AP_ATTACK' &&
      top.rank === 10 && top.lines[0] === '+165% Damage' && low.rank === 0 && low.lines[0] === '+15% Damage';
  });
  T('Mod card: the drain is coloured by fit: half in a matching slot, a quarter more in another polarity, plain with none', () => {
    const none = B.modCardModel(serration, 10, {}).drain, match = B.modCardModel(serration, 10, { slotPolarity: 'AP_ATTACK' }).drain, miss = B.modCardModel(serration, 10, { slotPolarity: 'AP_DEFENSE' }).drain;
    return none.value === 14 && none.fit === 'neutral' && none.text === '14' && match.value === 7 && match.fit === 'match' && miss.value === 18 && miss.fit === 'mismatch';
  });
  T('Mod card: an aura or stance shows the capacity it adds; a caller\'s own drain and a Riven\'s own name and text are used as given', () => {
    const aura = mod('Steel Charge', '/Lotus/Upgrades/Mods/Aura/PlayerMeleeDamageAuraMod', 'RARE', { baseDrain: -2, fusionLimit: 5, type: 'AURA' });
    const riven = mod('Rifle Riven Mod', '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', 'COMMON', { baseDrain: 10, fusionLimit: 8, polarity: '' });
    const a = B.modCardModel(aura, 5, { slotPolarity: 'AP_ATTACK' }).drain, r = B.modCardModel(riven, 8, { name: 'Braton Visi-critatis', text: ['+187.3% Critical Chance', '-44% Zoom'], drain: { drain: 9, fit: 'match' }, compat: 'Braton' });
    return a.value === -14 && a.text === '+14' && a.fit === 'match' && r.name === 'Braton Visi-critatis' && r.lines.length === 2 && r.drain.value === 9 && r.drain.fit === 'match' && r.compat === 'BRATON' && r.look === 'riven' &&
      B.modCardModel(serration, 10, { slotPolarity: 'AP_DEFENSE', drain: 16 }).drain.value === 16 && B.modCardModel(serration, 10, { slotPolarity: 'AP_DEFENSE', drain: 16 }).drain.fit === 'mismatch';
  });
  T('Mod card: a mod with no rank text (a stance) shows its description', () => {
    const stance = mod('Crimson Dervish', '/Lotus/Upgrades/Mods/Stances/X', 'RARE', { fusionLimit: 3, baseDrain: -2, description: ['Fast strikes.'], type: 'STANCE' });
    const m = B.modCardModel(stance, 3, {});
    return m.lines.join() === 'Fast strikes.' && m.maxRank === 3 && m.compat === 'STANCE';
  });
  T('Arcane card: pips to 5 (3 for the older four-step arcanes), DE\'s text once (a line repeated alone is dropped)', () => {
    const guardian = { name: 'Arcane Guardian', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Defensive/ArmourOnDamage', rarity: 'UNCOMMON',
      levelStats: Array.from({ length: 6 }, (_, i) => ({ stats: i < 3 ? ['On Damaged:\r\n15% chance for +' + 150 * (i + 1) + ' Armor for 20s'] : ['On Damaged:\r\n15% chance for +' + 150 * (i + 1) + ' Armor for 20s\r\n+1 Arcane Revive', '+1 Arcane Revive'] })) };
    const old = { name: 'Old', levelStats: [{ stats: ['a'] }, { stats: ['b'] }, { stats: ['c'] }, { stats: ['d'] }] };
    const a = B.arcaneModel(guardian, 5), b = B.arcaneModel(guardian, 9), c = B.arcaneModel(old, 2);
    return a.maxRank === 5 && a.rank === 5 && a.lines.length === 1 && a.lines[0] === 'On Damaged: 15% chance for +900 Armor for 20s +1 Arcane Revive' && a.rarity === 'uncommon' && b.rank === 5 && c.maxRank === 3 && c.lines[0] === 'c';
  });
  T('Arcane card: the symbol sits on the device of the arcane\'s rarity (core set); an arcane with no rarity in the export sits on the common one', () =>
    P.arcaneBackUrl('LEGENDARY') === '/img/core/arcane-legendary.png' && P.arcaneBackUrl('Rare') === '/img/core/arcane-rare.png' && P.arcaneBackUrl('UNCOMMON') === '/img/core/arcane-uncommon.png' &&
    P.arcaneBackUrl(undefined) === '/img/core/arcane-common.png' && P.arcaneBackUrl('../x') === '/img/core/arcane-common.png' && B.arcaneModel({ name: 'No rarity', levelStats: [{ stats: ['a'] }] }, 0).rarity === 'common' &&
    B.arcaneModel({ name: 'L', rarity: 'LEGENDARY', levelStats: [{ stats: ['a'] }] }, 0).rarity === 'legendary' && P.arcaneRankUrl(true) === '/img/core/arcane-rank-on.png' && P.arcaneRankUrl(false) === '/img/core/arcane-rank-off.png');
  T('Archon shard: each colour the account names has DE\'s picture; a tauforged one is the same picture over the game\'s halo picture; an unknown colour has none', () =>
    B.shardHaloId('Crimson') === '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmarMythic' && B.shardHaloId('Emerald') === '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalGreenMythic' && B.shardHaloId('ACC_PINK') === null &&
    ['Crimson', 'Azure', 'Amber', 'Emerald', 'Topaz', 'Violet'].every(c => /^\/picture\?id=/.test(P.pictureUrl(B.shardId(c)) || '')) &&
    B.shardId('Crimson') === '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar' && B.shardId('Azure') === '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalBoreal' &&
    B.shardId('ACC_PINK') === null && B.shardName({ colour: 'Amber', tauforged: true }) === 'Tauforged Amber Archon Shard' && B.shardName(null) === 'Archon Shard');
  T('Build grid: laid out like the upgrade screen (aura and Exilus, or stance and Exilus, or Exilus alone; eight mods in two rows; arcanes; shards)', () => {
    const rows = (kind, c) => B.gridPlan(kind, c).map(r => r.row + ':' + r.keys.join(',')).join(' | ');
    return rows('warframe', { shards: 5 }) === 'top:aura,exilus | mods1:mod0,mod1,mod2,mod3 | mods2:mod4,mod5,mod6,mod7 | arcanes:arcane0,arcane1 | shards:shard0,shard1,shard2,shard3,shard4' &&
      rows('melee') === 'top:stance,exilus | mods1:mod0,mod1,mod2,mod3 | mods2:mod4,mod5,mod6,mod7 | arcanes:arcane0' &&
      rows('gun', { arcanes: 3 }) === 'mods1:mod0,mod1,mod2,mod3 | mods2:mod4,mod5,mod6,mod7 | arcanes:arcane0,arcane1,arcane2 | side:exilus' &&
      rows('gun') === 'mods1:mod0,mod1,mod2,mod3 | mods2:mod4,mod5,mod6,mod7 | arcanes:arcane0 | side:exilus' && rows('melee', { stance: false }).startsWith('top:exilus | mods1:') &&
      rows('plain', { mods: 10 }) === 'mods1:mod0,mod1,mod2,mod3,mod4 | mods2:mod5,mod6,mod7,mod8,mod9' &&
      B.slotLabel('aura') === 'Aura' && B.slotLabel('mod0') === 'Slot 1' && B.slotLabel('arcane1') === 'Arcane 2';
  });
  T('Build grid: a planner\'s build becomes grid slots: each mod on the polarity it was fitted to, empty slots kept, a kept Riven as a Riven card', () => {
    const m = (name, id) => ({ name, uniqueName: id, rarity: 'RARE', polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 5 });
    const build = { mods: [{ mod: m('A', '/Lotus/a'), rank: 5 }, null, { mod: { name: 'Braton Crita', baseDrain: 10, polarity: 'AP_ATTACK' }, rank: 8 }, { mod: m('C', '/Lotus/c'), rank: 2 }],
      exilus: { mod: m('E', '/Lotus/e'), rank: 3 }, arcane: { mod: { name: 'Arc', uniqueName: '/Lotus/arc' }, rank: 4 } };
    const g = B.gridFromBuild(build, { mods: ['AP_ATTACK', '', 'AP_DEFENSE'], exilus: 'AP_TACTIC', aura: '' }, 1);
    const frame = B.gridFromBuild({ mods: [], aura: { mod: m('Aura', '/Lotus/aura'), rank: 5 }, arcanes: [{ mod: { name: 'X' }, rank: 5 }], shards: [{ colour: 'Azure' }, null] }, { mods: [], aura: 'AP_ATTACK' }, 2);
    return g.mods.length === 8 && g.mods[0].mod.name === 'A' && g.mods[0].polarity === 'AP_ATTACK' && g.mods[1] === null && g.mods[2].polarity === '' && g.mods[2].mod.riven === true && g.mods[2].name === 'Braton Crita' &&
      B.modLook(g.mods[2].mod).look === 'riven' && g.mods[3].polarity === 'AP_DEFENSE' && g.mods[3].rank === 2 && g.mods[4] === null && g.exilus.polarity === 'AP_TACTIC' && g.aura === null &&
      g.arcanes.length === 1 && g.arcanes[0].arcane.name === 'Arc' && g.arcanes[0].rank === 4 && g.shards.length === 0 &&
      frame.aura.polarity === 'AP_ATTACK' && frame.arcanes.length === 2 && frame.arcanes[1] === null && frame.shards.length === 1 && frame.mods.length === 8 && frame.exilus === null &&
      B.gridFromBuild(null, null).mods.length === 8;
  });
  T('Warframe build page: a carried item with Forma but no mods is saved with the build (its slot polarities come back); one with nothing at all is not', () => {
    const F = frameForge;
    frameForgeEmpty();
    F.frameId = '/Lotus/Powersuits/Made/UpFrame';
    Object.assign(frameForgeExtra('/Made/Up/ExaltedGun'), { polarities: { mods: ['', 'AP_ATTACK', '', '', '', '', '', ''], aura: '', exilus: '', stance: '' } });
    Object.assign(frameForgeExtra('/Made/Up/ExaltedSword'), { polarities: { mods: new Array(8).fill(''), aura: '', exilus: '', stance: 'AP_TACTIC' } });
    frameForgeExtra('/Made/Up/Nothing');
    const snap = JSON.parse(JSON.stringify(frameForgeSnapshot())), items = snap.extras.map(x => x.item).sort().join();
    frameForgeEmpty(); F.frameId = '';
    frameForgeOpenSaved(snap);
    const ok = items === '/Made/Up/ExaltedGun,/Made/Up/ExaltedSword' && frameForgeExtra('/Made/Up/ExaltedGun').polarities.mods[1] === 'AP_ATTACK' && frameForgeExtra('/Made/Up/ExaltedSword').polarities.stance === 'AP_TACTIC';
    frameForgeEmpty(); F.frameId = '';
    return ok;
  });
  T('Warframe build page: a saved build comes back as it was saved, and a damaged one opens as far as it can be read', () => {
    const F = frameForge;   // the page's own state (a top-level const of hephaestus-frame.js)
    frameForgeEmpty();
    Object.assign(F, { frameId: '/Lotus/Powersuits/Rhino/RhinoPrime', name: 'Tank', mods: [{ id: '/Lotus/a', rank: 10 }, null, { id: '/Lotus/c', rank: 3 }, null, null, null, null, null], aura: { id: '/Lotus/aura', rank: 5 },
      arcanes: [{ id: '/Lotus/arc', rank: 5 }, null], shards: [{ colour: 'Crimson', stat: 'Ability Strength', tauforged: true }, null, null, null, null], helminth: { ability: 'Roar', slot: 3 },
      invigorations: { offense: 'strength', utility: '' }, polarities: { mods: ['AP_ATTACK', '', '', '', '', '', '', 'AP_WARD'], aura: 'AP_ATTACK', exilus: '' } });
    const snap = JSON.parse(JSON.stringify(frameForgeSnapshot()));
    frameForgeEmpty(); F.frameId = '';
    frameForgeOpenSaved(snap);
    const back = F.frameId === '/Lotus/Powersuits/Rhino/RhinoPrime' && F.name === 'Tank' && F.buildId === snap.id && F.mods.length === 8 && F.mods[0].rank === 10 && F.mods[1] === null && F.mods[2].id === '/Lotus/c' &&
      F.aura.id === '/Lotus/aura' && F.exilus === null && F.arcanes[0].rank === 5 && F.arcanes[1] === null && F.shards.length === 5 && F.shards[0].tauforged === true && F.shards[1] === null &&
      F.helminth.ability === 'Roar' && F.helminth.slot === 3 && F.invigorations.offense === 'strength' && F.polarities.mods[7] === 'AP_WARD' && F.polarities.aura === 'AP_ATTACK' && F.polaritiesFrom === 'build';
    frameForgeOpenSaved({ id: 'x', frame: '/Lotus/Powersuits/Rhino/Rhino', mods: [{ rank: 4 }, 'junk', { id: '/Lotus/z', rank: 'two' }], shards: [null, { colour: 'Azure', stat: 'Armor Max' }], helminth: { slot: 2 } });
    const odd = F.mods.length === 8 && F.mods[0] === null && F.mods[1] === null && F.mods[2].id === '/Lotus/z' && F.mods[2].rank === 0 && F.aura === null && F.arcanes.join() === ',' && F.shards[0] === null &&
      F.shards[1].colour === 'Azure' && F.shards[1].tauforged === false && F.helminth === null && F.invigorations.offense === '' && F.polarities.mods.join('') === '' && F.name === '';
    frameForgeEmpty(); F.frameId = '';
    return back && odd;
  });
  T('Best slots: mods move to the slots where they drain least, the slots\' polarities staying put; a build that already fits is left alone', () => {
    const C = window.PantheonCapacity, m = (name, pol, base) => ({ mod: { name, polarity: pol, baseDrain: base == null ? 4 : base }, rank: 10 });
    const pols = ['AP_ATTACK', 'AP_DEFENSE', '', '', '', '', '', 'AP_TACTIC'];
    // A Vazarin mod on the Madurai slot, a Madurai mod on the Vazarin slot, a Naramon mod on a blank slot, an empty slot between.
    const mods = [m('V', 'AP_DEFENSE'), m('M', 'AP_ATTACK'), m('N', 'AP_TACTIC'), null, m('plain', ''), null, null, null];
    const r = C.bestSlots(pols, mods), names = r.order.map(j => (mods[j] ? mods[j].mod.name : '-'));
    const drainOf = order => order.reduce((t, j, i) => t + (mods[j] ? C.drain(mods[j].mod, mods[j].rank, pols[i]).drain : 0), 0);
    const fine = C.bestSlots(pols, [m('M', 'AP_ATTACK'), m('V', 'AP_DEFENSE'), null, null, null, null, null, m('N', 'AP_TACTIC')]);
    return names[0] === 'M' && names[1] === 'V' && names[7] === 'N' && names.filter(n => n === 'plain').length === 1 && [...r.order].sort().join() === '0,1,2,3,4,5,6,7' &&
      r.before === 18 + 18 + 14 + 14 && r.after === 7 + 7 + 7 + 14 && r.after === drainOf(r.order) && r.moved >= 3 && names[4] === 'plain' &&
      fine.moved === 0 && fine.order.join() === '0,1,2,3,4,5,6,7' && fine.before === fine.after && C.bestSlots([], []).order.length === 0;
  });
  T('Best slots: a big mod takes the matching slot before a small one, and an Umbra mod only gains on an Umbra slot', () => {
    const C = window.PantheonCapacity, m = (name, pol, base, rank) => ({ mod: { name, polarity: pol, baseDrain: base }, rank });
    const mods = [m('small', 'AP_ATTACK', 2, 3), m('big', 'AP_ATTACK', 6, 10), m('umbra', 'AP_UMBRA', 6, 10), null];
    const r = C.bestSlots(['AP_ATTACK', '', 'AP_UMBRA', 'AP_ANY'], mods), at = name => r.order.findIndex(j => mods[j] && mods[j].mod.name === name);
    // One Madurai slot and one any-polarity slot for two Madurai mods: both end up halved; the Umbra mod stays on its slot.
    return at('umbra') === 2 && [at('big'), at('small')].sort().join() === '0,3' && r.after === 8 + 3 + 8 && r.before === 3 + 16 + 8;
  });
  T('Fittings: what is fitted to an arsenal item: Forma by kind, the adapters, the Reactor, the lens', () => {
    const A = window.PantheonAccount;
    const inv = { Suits: [{ ItemId: { $oid: 's1' }, ItemType: '/Lotus/Powersuits/Rhino/RhinoPrime', XP: 900000, Polarized: 5, Features: 3, FocusLens: '/Lotus/Upgrades/Focus/AttackLensGreater',
        Polarity: [{ Slot: 0, Value: 'AP_UMBRA' }, { Slot: 3, Value: 'AP_UMBRA' }, { Slot: 8, Value: 'AP_ANY' }, { Slot: 5, Value: 'AP_ATTACK' }] }],
      LongGuns: [{ ItemId: { $oid: 'w1' }, ItemType: '/Lotus/Weapons/Tenno/Rifle/Rifle', XP: 0, Features: 32, FocusLens: '/Lotus/Upgrades/Focus/WardLensOstron' }, { ItemId: { $oid: 'w2' }, ItemType: '/Lotus/Weapons/Tenno/Rifle/Rifle2', XP: 0, Polarized: 1, Polarity: [{ Slot: 1, Value: 'AP_UMBRA' }, { Slot: 2, Value: 'AP_UMBRA' }] }] };
    const acc = A.buildAccount(inv, []), of = t => A.fittings(acc.arsenal.find(x => x.type === t));
    const f = of('/Lotus/Powersuits/Rhino/RhinoPrime'), g = of('/Lotus/Weapons/Tenno/Rifle/Rifle'), h = of('/Lotus/Weapons/Tenno/Rifle/Rifle2'), none = A.fittings(null);
    return f.forma === 5 && f.umbra === 2 && f.omni === 1 && f.plain === 2 && f.exilus === true && f.doubled === true && f.arcaneAdapter === false && f.lens.name === 'Greater Madurai Lens' && f.lens.school === 'Madurai' &&
      g.forma === 0 && g.plain === 0 && g.arcaneAdapter === true && g.exilus === false && g.lens.name === 'Eidolon Unairu Lens' && h.umbra === 2 && h.plain === 0 && h.lens === null &&
      A.lensOf('/Lotus/Upgrades/Focus/PowerLens').name === 'Zenurik Lens' && A.lensOf('/Lotus/Upgrades/Focus/TacticLensLua').kind === 'Lua' && A.lensOf('/Lotus/Other') === null && A.lensOf(null) === null &&
      none.forma === 0 && none.lens === null && none.exilus === false;
  });
  T('Build grid: the mods and their top row are one block, the arcanes a column beside it, the shards under; a slot\'s open card is on hand', () => {
    const m = name => ({ mod: { name, uniqueName: '/Lotus/Upgrades/Mods/X/' + name, rarity: 'RARE', polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 5, levelStats: [{ stats: ['+1'] }, { stats: ['+2'] }] }, rank: 1, polarity: 'AP_ATTACK' });
    const arc = { arcane: { name: 'Arc', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Defensive/ArmourOnDamage', rarity: 'RARE', levelStats: [{ stats: ['a'] }, { stats: ['b'] }] }, rank: 1 };
    const g = buildGrid({ kind: 'warframe', aura: m('Aura'), exilus: null, mods: [m('One'), null, null, null, null, null, null, null], arcanes: [arc, null], shards: [{ colour: 'Azure' }, null] });
    const gun = buildGrid({ kind: 'gun', exilus: m('Ex'), mods: [], arcanes: [null] });
    const rows = sel => [...g.querySelectorAll(sel)].map(r => r.className.replace('bg-row bg-row-', '')).join();
    return rows('.bg-main > .bg-row') === 'top,mods1,mods2' && rows('.bg-aside > .bg-row') === 'arcanes' && rows('.build-grid > .bg-row') === 'shards bg-shards-2' &&
      g.querySelector('.bg-body').children.length === 2 && g.classList.contains('bg-warframe') && gun.classList.contains('bg-gun') && gun.querySelectorAll('.bg-row-top').length === 0 &&
      [...gun.querySelectorAll('.bg-aside .bg-slot')].map(n => n.getAttribute('data-slot')).join() === 'arcane0,exilus' &&
      g.openCard('mod0').classList.contains('mc-open') && g.openCard('aura').getAttribute('aria-label').startsWith('Aura') && g.openCard('mod1') === null && g.openCard('exilus') === null &&
      g.openCard('arcane0').querySelector('.arcane-text') !== null && g.openCard('arcane1') === null && g.openCard('shard0').classList.contains('shard-card') && /Azure Archon Shard/.test(g.openCard('shard0').textContent) && g.openCard('shard1') === null && g.querySelectorAll('.bg-pop').length === 0;
  });
  T('Exalted: what a Warframe carries besides itself: its abilities\' exalted weapons (the Prime or Umbra one for such a frame), an exalted item named after it, its other body', () => {
    const A = window.PantheonAbilities;
    const table = { frames: { Excalibur: { id: '/f/Ex', abilities: ['Slash Dash', 'Exalted Blade'] }, 'Excalibur Umbra': { id: '/f/ExU', abilities: ['Slash Dash', 'Exalted Blade'] },
        Titania: { id: '/f/Ti', abilities: ['Razorwing'] }, Garuda: { id: '/f/Ga', abilities: ['Dread Mirror'] }, 'Garuda Prime': { id: '/f/GaP', abilities: ['Dread Mirror'] },
        Sevagoth: { id: '/f/Wraith', abilities: ['Reap', 'Exalted Shadow'] }, "Sevagoth's Shadow": { id: '/f/Reaper', abilities: [], partOf: 'Sevagoth' },
        'Sirius & Orion': { id: null, abilities: [], bodies: ['Sirius', 'Orion'] }, Sirius: { id: '/f/SiriusSuit', abilities: [], partOf: 'Sirius & Orion' }, Orion: { id: '/f/OrionSuit', abilities: [], partOf: 'Sirius & Orion' }, Rhino: { id: '/f/Rh', abilities: ['Roar'] } },
      abilities: { 'Slash Dash': {}, Roar: {}, Reap: {}, 'Dread Mirror': {}, 'Exalted Blade': { exalted: ['Exalted Blade'] }, Razorwing: { exalted: ['Dex Pixia', 'Diwata'] }, 'Exalted Shadow': { exalted: ['Shadow Claws'] } },
      weapons: { 'Exalted Blade': { id: '/w/DoomSword', slot: 'Melee' }, 'Exalted Umbra Blade': { id: '/w/DoomSwordUmbra', slot: 'Melee' }, 'Dex Pixia': { id: '/w/Pixia', slot: 'Secondary' }, Diwata: { id: '/w/Diwata', slot: 'Melee' }, 'Shadow Claws': { id: '/w/Claws', slot: 'Melee' } } };
    const exported = [{ name: 'Garuda Talons', uniqueName: '/Lotus/Powersuits/Garuda/GarudaClaws', productCategory: 'SpecialItems' }, { name: 'Garuda Prime Talons', uniqueName: '/Lotus/Powersuits/Garuda/GarudaPrimeClaws', productCategory: 'SpecialItems' },
      { name: 'Garuda Fake', uniqueName: '/Lotus/Powersuits/Garuda/NotExalted', productCategory: 'Melee' }];
    const of = (name, id) => A.associated(table, { name, id }, exported).map(x => x.kind + ':' + x.name + ':' + x.id + (x.slot ? ':' + x.slot : '') + (x.from ? ':' + x.from : '')).join(' | ');
    return of('Excalibur', '/f/Ex') === 'weapon:Exalted Blade:/w/DoomSword:Melee:Exalted Blade' && of('Excalibur Umbra', '/f/ExU') === 'weapon:Exalted Umbra Blade:/w/DoomSwordUmbra:Melee:Exalted Blade' &&
      of('Titania', '/f/Ti') === 'weapon:Dex Pixia:/w/Pixia:Secondary:Razorwing | weapon:Diwata:/w/Diwata:Melee:Razorwing' &&
      of('Garuda', '/f/Ga') === 'weapon:Garuda Talons:/Lotus/Powersuits/Garuda/GarudaClaws:Melee' && of('Garuda Prime', '/f/GaP') === 'weapon:Garuda Prime Talons:/Lotus/Powersuits/Garuda/GarudaPrimeClaws:Melee' &&
      of('Sevagoth', '/f/Wraith') === "weapon:Shadow Claws:/w/Claws:Melee:Exalted Shadow | body:Sevagoth's Shadow:/f/Reaper" &&
      of('Sirius & Orion', '/f/SiriusSuit') === 'body:Orion:/f/OrionSuit' && of('Rhino', '/f/Rh') === '' && A.associated(null, null).length === 0;
  });
  T('Exalted: an exalted item the wiki does not list yet is taken from the Warframe\'s own folder in DE\'s data (Brysko\'s Corecracker), its own variant only, a revolver as a Secondary', () => {
    const A = window.PantheonAbilities, P = '/Lotus/Powersuits/';
    const table = { frames: { Brysko: { id: null, abilities: ['Brysko ability 4'], _wiki: { placeholder: true } }, Excalibur: { id: P + 'Excalibur/Excalibur', abilities: ['Exalted Blade'] } },
      abilities: { 'Exalted Blade': { exalted: ['Exalted Blade'] } }, weapons: { 'Exalted Blade': { id: P + 'Excalibur/DoomSword', slot: 'Melee' } } };
    const exported = [{ name: 'Corecracker', uniqueName: P + 'Brysko/BryskoRevolver', productCategory: 'SpecialItems', trigger: 'SEMI', description: 'Speaks louder than words.' },
      { name: 'Corecracker Prime', uniqueName: P + 'Brysko/BryskoRevolverPrime', productCategory: 'SpecialItems', trigger: 'SEMI' },
      { name: 'Brysko Fists', uniqueName: P + 'Brysko/BryskoFists', productCategory: 'SpecialItems' },
      { name: 'Hound Gun', uniqueName: P + 'Brysko/Hound/HoundGun', productCategory: 'SpecialItems', trigger: 'AUTO' },
      { name: 'Exalted Blade', uniqueName: P + 'Excalibur/DoomSword', productCategory: 'SpecialItems' }, { name: 'Exalted Prime Blade', uniqueName: P + 'Excalibur/DoomSwordPrime', productCategory: 'SpecialItems' }];
    const of = (name, id) => A.associated(table, { name, id }, exported).map(x => x.name + ':' + x.slot).join(' | ');
    return of('Brysko', P + 'Brysko/Brysko') === 'Brysko Fists:Melee | Corecracker:Secondary'
      && of('Excalibur', P + 'Excalibur/Excalibur') === 'Exalted Blade:Melee' && of('Brysko', 'Brysko') === 'Brysko Fists:Melee';
  });
  T('Exalted: a Hound in a Warframe\'s own exalted list (Brysko\'s Laika, filed with the companions) is a companion of its own, with its weapon the export leaves out (the Stena-Zix, a melee weapon)', () => {
    const A = window.PantheonAbilities, P = '/Lotus/Powersuits/';
    const exported = [{ name: 'Corecracker', uniqueName: P + 'Brysko/BryskoRevolver', productCategory: 'SpecialItems', trigger: 'SEMI' },
      { name: 'Laika', uniqueName: P + 'Brysko/Hound/BryskoHoundSuit', productCategory: 'SpecialItems', health: 750, shield: 275, armor: 500 },
      { name: 'Venari', uniqueName: P + 'Khora/Kavat/KhoraKavatPowerSuit', productCategory: 'SpecialItems', health: 100 }];
    const of = (name, id, exalted) => A.associated({ frames: {}, abilities: {}, weapons: {} }, { name, id, exalted }, exported)
      .map(x => x.kind + ':' + x.name + (x.slot ? ':' + x.slot : '') + (x.of ? ':of ' + x.of : '') + (x.kind === 'companion' ? ':' + (x.robot || (x.venari ? 'venari' : '')) + ':' + x.health + '/' + x.shield + '/' + x.armor : '')).join(' | ');
    const brysko = of('Brysko', P + 'Brysko/Brysko', [P + 'Brysko/BryskoRevolver', P + 'Brysko/Hound/BryskoHoundSuit']);
    const stena = A.associated({}, { name: 'Brysko', id: P + 'Brysko/Brysko', exalted: [P + 'Brysko/Hound/BryskoHoundSuit'] }, exported).find(x => x.name === 'Stena-Zix');
    // (2026-12-19, later) Khora's Venari is shown the same way: a beast, with her claws (her own test is below).
    return brysko === 'weapon:Corecracker:Secondary | companion:Laika:hound:750/275/500 | weapon:Stena-Zix:Melee:of Laika'
      && stena.record.totalDamage === 375 && stena.record.productCategory === 'Melee' && !stena.posture
      && of('Brysko', P + 'Brysko/Brysko', []) === 'weapon:Corecracker:Secondary' && of('Khora', P + 'Khora/Khora', [P + 'Khora/Kavat/KhoraKavatPowerSuit']) === 'companion:Venari:venari:100/0/0 | weapon:Venari claws:Melee:of Venari';
  });
  T('Exalted: Khora\'s Venari (Venari Prime for Khora Prime) in her exalted list is a beast of her own (companion, beast and Kavat mods), with her claws as her weapon: the wiki\'s row, filed under the account\'s claws id, with a posture slot', () => {
    const A = window.PantheonAbilities, CP = window.PantheonCompanion, P = '/Lotus/Powersuits/', BW = '/Lotus/Types/Friendly/Pets/BeastWeapons/';
    const exported = [{ name: 'Whipclaw', uniqueName: P + 'Khora/KhoraWhipclawWeapon', productCategory: 'SpecialItems' },
      { name: 'Venari', uniqueName: P + 'Khora/Kavat/KhoraKavatPowerSuit', productCategory: 'SpecialItems', health: 900, shield: 0, armor: 350 },
      { name: 'Venari Prime', uniqueName: P + 'Khora/Kavat/KhoraPrimeKavatPowerSuit', productCategory: 'SpecialItems', health: 1050, shield: 0, armor: 450 },
      { name: 'Kavat Thing', uniqueName: P + 'Khora/Kavat/Other', productCategory: 'Sentinels' }];
    const list = (name, id, exalted) => A.associated({ frames: {}, abilities: {}, weapons: {} }, { name, id, exalted }, exported);
    const khora = list('Khora', P + 'Khora/Khora', [P + 'Khora/Kavat/KhoraKavatPowerSuit', P + 'Khora/KhoraWhipclawWeapon']);
    const prime = list('Khora Prime', P + 'Khora/KhoraPrime', [P + 'Khora/Kavat/KhoraPrimeKavatPowerSuit']);
    const ve = khora.find(x => x.kind === 'companion'), claws = khora.find(x => x.of === 'Venari'), pc = prime.find(x => x.of === 'Venari Prime');
    // The Warframe screen builds her record as DE's (SpecialItems, venari): a beast with the Kavat words.
    const c = { name: ve.name, uniqueName: ve.id, productCategory: 'SpecialItems', venari: ve.venari };
    return khora.map(x => x.name).join() === 'Whipclaw,Venari,Venari claws' && ve.venari === true && !ve.robot && ve.health === 900 && ve.armor === 350 &&
      CP.kindOf(c) === 'beast' && CP.compats(c).join() === 'COMPANION,Venari,BEAST,Kavat' &&
      claws.id === BW + 'VenariPetWeapon' && claws.slot === 'Melee' && claws.posture === true && claws.record.uniqueName === BW + 'VenariPetWeapon' &&
      claws.record.totalDamage === 40 && claws.record.claws.compats.join() === 'Claws,Kavat Claws' &&
      pc.id === BW + 'VenariPrimePetWeapon' && pc.record.totalDamage === 55 && pc.name === 'Venari Prime claws' &&
      list('Khora', P + 'Khora/Khora', [P + 'Khora/Kavat/Other']).map(x => x.name).join() === 'Whipclaw';
  });
  T('Exalted: the account lists exalted items with their configs; what sits past the eight mods is kept in order, and a Warframe\'s second aura too', () => {
    const A = window.PantheonAccount, up = (id, type, lvl) => ({ ItemId: { $oid: id }, ItemType: type, UpgradeFingerprint: JSON.stringify({ lvl }) }), M = '/Lotus/Upgrades/Mods/';
    const inv = { Upgrades: [up('m1', M + 'Melee/WeaponMeleeDamageMod', 10), up('m2', M + 'Melee/MeleeReach', 5), up('f1', M + 'Warframe/AvatarHealthMaxMod', 10), up('f2', M + 'Aura/EnergySiphon', 5), up('f3', M + 'Aura/PlayerMeleeDamageAuraMod', 5), up('f4', M + 'Warframe/Exilus', 3)],
      SpecialItems: [{ ItemId: { $oid: 'x1' }, ItemType: '/Lotus/Powersuits/Excalibur/DoomSword', XP: 450000, Polarized: 2, Features: 1, Polarity: [{ Slot: 7, Value: 'AP_ATTACK' }], Configs: [{ Upgrades: ['m1', '', '', '', '', '', '', '', 'm2'] }] }],
      Suits: [{ ItemId: { $oid: 's1' }, ItemType: '/Lotus/Powersuits/Choir/Choir', XP: 0, Configs: [{ Upgrades: ['f1', '', '', '', '', '', '', '', 'f2', 'f4', '', '', 'f3'] }] }] };
    const acc = A.buildAccount(inv, []), blade = acc.arsenal.find(x => x.type === '/Lotus/Powersuits/Excalibur/DoomSword'), jade = acc.arsenal.find(x => x.type === '/Lotus/Powersuits/Choir/Choir');
    return !!blade && blade.group === 'Exalted' && blade.source === 'SpecialItems' && blade.forma === 2 && blade.features.includes('Catalyst/Reactor') && blade.builds.length === 1 &&
      blade.builds[0].mods[7].type.endsWith('WeaponMeleeDamageMod') && blade.builds[0].extra.length === 1 && blade.builds[0].extra[0].type.endsWith('MeleeReach') && blade.builds[0].exilus === null &&
      jade.builds[0].aura.type.endsWith('EnergySiphon') && jade.builds[0].exilus.type.endsWith('Exilus') && jade.builds[0].extra.length === 1 && jade.builds[0].extra[0].type.endsWith('PlayerMeleeDamageAuraMod');
  });
  T('Exalted Forma: an exalted item\'s Exilus and stance slots keep their polarities, laid out as the weapon it is (a gun\'s Exilus at 8; a melee weapon\'s stance at 8 and Exilus at 9, or Exilus at 8 without a stance slot; a body as a Warframe; a carried Hound ten mod slots); with no kind only the mods, as before', () => {
    const C = window.PantheonCapacity, list = [{ Slot: 0, Value: 'AP_ATTACK' }, { Slot: 8, Value: 'AP_TACTIC' }, { Slot: 9, Value: 'AP_DEFENSE' }];
    const gun = C.slotPolarities(list, 'SpecialItems', 'Primary'), pistol = C.slotPolarities(list, 'SpecialItems', { kind: 'Secondary' });
    const melee = C.slotPolarities(list, 'SpecialItems', { kind: 'Melee', stance: true }), whip = C.slotPolarities(list, 'SpecialItems', { kind: 'Melee', stance: false });
    const body = C.slotPolarities(list, 'SpecialItems', 'body'), hound = C.slotPolarities(list, 'SpecialItems', 'companion'), none = C.slotPolarities(list, 'SpecialItems');
    return gun.mods.length === 8 && gun.mods[7] === 'AP_ATTACK' && gun.exilus === 'AP_TACTIC' && gun.stance === null && pistol.exilus === 'AP_TACTIC' &&
      melee.stance === 'AP_TACTIC' && melee.exilus === 'AP_DEFENSE' && whip.exilus === 'AP_TACTIC' && whip.stance === null &&
      body.aura === 'AP_TACTIC' && body.exilus === 'AP_DEFENSE' &&
      hound.mods.length === 10 && hound.mods[9] === 'AP_ATTACK' && hound.mods[1] === 'AP_TACTIC' && hound.mods[0] === 'AP_DEFENSE' && hound.exilus === null &&
      none.mods.length === 8 && none.exilus === null && none.stance === null && C.slotPolarities(list, 'MechSuits').mods.length === 12 && C.slotPolarities(list, 'MechSuits').mods[11] === 'AP_ATTACK';
  });
  T('Carried Hound: its Forma from the account land on its ten slots in reverse (file slots 7, 8 and 6 are the game\'s slots 3, 2 and 4), and its capacity is a companion\'s, 60 at rank 30 with a Reactor, mods on matching slots draining half', () => {
    const A = window.PantheonAccount, C = window.PantheonCapacity, T2 = '/Lotus/Powersuits/MadeUp/Hound/MadeUpHoundSuit';
    const acc = A.buildAccount({ SpecialItems: [{ ItemId: { $oid: 'h1' }, ItemType: T2, XP: 0, Features: 1, Polarized: 3,
      Polarity: [{ Slot: 7, Value: 'AP_ATTACK' }, { Slot: 8, Value: 'AP_ATTACK' }, { Slot: 6, Value: 'AP_ANY' }] }] }, []);
    const own = acc.arsenal.find(a => a.type === T2), sp = C.slotPolarities(own.polarity, own.source, 'companion');
    const mod = (pol, base) => ({ mod: { name: 'm', polarity: pol, baseDrain: base }, rank: 5 });
    // Slot 2 (index 1) Madurai under a Madurai mod: (4 + 5) / 2 rounded up = 5; slot 4 (index 3) Omni under a Vazarin mod: 5;
    // slot 6 (index 5) no polarity: 9; slot 7 (index 6) no polarity under an 11-drain mod: 16. 5 + 5 + 9 + 16 = 35 of 60.
    const slots = sp.mods.map((p, i) => (i === 1 ? Object.assign(mod('AP_ATTACK', 4), { polarity: p }) : i === 3 ? Object.assign(mod('AP_DEFENSE', 4), { polarity: p })
      : i === 5 ? Object.assign(mod('AP_TACTIC', 4), { polarity: p }) : i === 6 ? Object.assign(mod('', 11), { polarity: p }) : null)).filter(Boolean);
    const cap = C.capacity({ rank: 30, masteryRank: 0, doubled: own.features.includes('Catalyst/Reactor'), slots });
    return sp.mods.length === 10 && sp.mods[1] === 'AP_ATTACK' && sp.mods[2] === 'AP_ATTACK' && sp.mods[3] === 'AP_ANY' && sp.mods.filter(Boolean).length === 3 &&
      cap.total === 60 && cap.used === 35 && cap.remaining === 25;
  });
  T('Build grid: a Warframe with two aura slots gets a second aura slot beside the first', () => {
    const rows = B.gridPlan('warframe', { auras: 2 }).map(r => r.row + ':' + r.keys.join(',')).join(' | ');
    const g = buildGrid({ kind: 'warframe', auras: 2, mods: [], arcanes: [null, null] });
    return rows.startsWith('top:aura,aurab,exilus | mods1:') && B.slotLabel('aurab') === 'Second aura' && g.classList.contains('bg-two-auras') && g.querySelectorAll('.bg-row-top .bg-slot').length === 3 &&
      !!g.querySelector('.bg-slot-aurab') && B.gridPlan('warframe', {})[0].keys.join() === 'aura,exilus' && buildGrid({ kind: 'gun', mods: [], arcanes: [] }).querySelectorAll('.bg-aside .bg-slot').length === 1 &&
      buildGrid({ kind: 'melee', noStance: true, mods: [], arcanes: [null] }).querySelectorAll('.bg-row-top .bg-slot').length === 1 && P.pictureUrl('/Lotus/Powersuits/Wraith/Reaper') === '/img/core/frame-sevagoth-shadow.png' &&
      P.pictureUrl('/Lotus/Powersuits/Wraith/SevagothShadowPrime') === '/img/core/frame-sevagoth-prime-shadow.png';
  });
  T('Capacity bar: written left / total as the game does; the bar fills with what is used; over capacity is said', () => {
    const a = B.capacityModel({ used: 54, total: 78, remaining: 24 }), b = B.capacityModel({ used: 77, total: 70, remaining: -7 }), c = B.capacityModel(null);
    return a.text === '24/78' && Math.abs(a.share - 54 / 78) < 1e-9 && a.over === 0 && b.text === '-7/70' && b.share === 1 && b.over === 7 && c.text === '0/0' && c.share === 0;
  });
  T('Sub-tabs: a page opens on the tab asked for, else the one remembered, else the first; the last tab is kept per page', () => {
    const data = {}, store = { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
    const ids = ['next', 'weapon', 'frame'];
    const first = B.pickTab(ids, B.rememberedTab('omoikane', store), null);
    B.rememberTab('omoikane', 'frame', store); B.rememberTab('mimir', 'search', store);
    const broken = { getItem: () => { throw new Error('no storage'); }, setItem: () => { throw new Error('no storage'); } };
    return first === 'next' && B.rememberedTab('omoikane', store) === 'frame' && B.rememberedTab('mimir', store) === 'search' && B.rememberedTab('kairos', store) === null &&
      B.pickTab(ids, 'frame', null) === 'frame' && B.pickTab(ids, 'frame', 'weapon') === 'weapon' && B.pickTab(ids, 'gone', 'also gone') === 'next' && B.pickTab([], 'x', 'y') === null &&
      JSON.parse(data[B.TAB_KEY]).omoikane === 'frame' && B.rememberTab('x', 'y', broken) === false && B.rememberedTab('x', broken) === null && B.rememberTab('', 'y', store) === false;
  });
  T('Sub-tabs: a page steps over a bare tab (nothing in it now) without forgetting the player\'s own; one the player opens by hand stays open', () => {
    const page = 'made-up-bare', make = bare => subTabs(page, [{ id: 'costs', label: 'Costs', draw: () => [], bare }, { id: 'sell', label: 'Selling', draw: () => [] }]);
    const kept = B.rememberedTab(page);
    B.rememberTab(page, 'costs');
    const over = make(true), stepped = over.currentTab() === 'sell' && B.rememberedTab(page) === 'costs', back = make(false).currentTab() === 'costs';
    over.showTab('costs');
    const byHand = make(true).currentTab() === 'costs';
    over.showTab('sell');
    const left = make(true).currentTab() === 'sell' && B.rememberedTab(page) === 'sell';
    delete bareTabPicked[page]; if (kept === null) { const all = JSON.parse(localStorage.getItem(B.TAB_KEY)); delete all[page]; localStorage.setItem(B.TAB_KEY, JSON.stringify(all)); }
    return stepped && back && byHand && left;
  });
  T('Sub-tabs: the arrow keys move along the bar and wrap round; Home and End jump', () => {
    const ids = ['a', 'b', 'c'];
    return B.tabByKey(ids, 'a', 'ArrowRight') === 'b' && B.tabByKey(ids, 'c', 'ArrowRight') === 'a' && B.tabByKey(ids, 'a', 'ArrowLeft') === 'c' && B.tabByKey(ids, 'b', 'Home') === 'a' && B.tabByKey(ids, 'b', 'End') === 'c' && B.tabByKey(ids, 'b', 'Enter') === null;
  });

  // The helper's content policy (style-src 'self') refuses style attributes; this page carries the same rule. The
  // mod card's size (--mc-s), the arcane's width, the capacity bar's fill and every chart colour are styles.
  T('Page rule: a style attribute is refused here as in the app, and el() (the real one, app/js/dom.js) still sets a style', () => {
    const raw = document.createElement('div');
    raw.setAttribute('style', 'width:40px;--mc-s:0.5');
    const made = el('div', { class: 'modcard', style: 'width:40px;--mc-s:0.5' }, 'x', null, false, el('b', {}, 'y'));
    return raw.style.width === '' && raw.style.getPropertyValue('--mc-s') === '' &&
      made.style.width === '40px' && made.style.getPropertyValue('--mc-s').trim() === '0.5' && made.className === 'modcard' && made.textContent === 'xy';
  });
  T('Page rule: a mod card keeps its size, an arcane its width and the capacity bar its fill under it', () => {
    const card = modCard({ name: 'Serration', uniqueName: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', rarity: 'UNCOMMON', polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 10 }, 10, { compact: true, width: 128 });
    const arc = arcanePicture({ name: 'A', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Defensive/ArmourOnDamage', rarity: 'RARE', levelStats: [{ stats: ['a'] }] }, 92);
    const cap = capacityBar({ used: 30, total: 60, remaining: 30 }), over = capacityBar({ used: 70, total: 60, remaining: -10 });
    const grid = buildGrid({ kind: 'gun', mods: [] });
    return card.style.getPropertyValue('--mc-s').trim() === '0.5000' && arc.style.getPropertyValue('--arc-w').trim() === '92px' &&
      cap.querySelector('.cap-track i').style.width === '50%' && over.querySelector('.cap-track i').style.width === '100%' &&
      grid.querySelector('.bg-hole').style.getPropertyValue('--mc-s') !== '' && grid.querySelectorAll('.bg-slot').length === 10;
  });
  T('Upgrade screen like the game (s57): the capacity bar is what is left; the tray draws cards for mods it is given; an empty slot shows its polarity', () => {
    const left = capacityBar({ used: 15, total: 60, remaining: 45 }).querySelector('.cap-track i').style.width;
    const serration = { name: 'Serration', uniqueName: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', rarity: 'UNCOMMON', polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 10 };
    const cards = modTray({ label: 'Mods', items: [{ id: 'a', name: 'Serration', item: serration }], onPick: () => {}, onRemove: () => {} });
    const pills = modTray({ label: 'Mods', items: [{ id: 'a', name: 'Serration' }], onPick: () => {}, onRemove: () => {} });
    const grid = buildGrid({ kind: 'gun', mods: [{ polarity: 'AP_ATTACK' }], onDrop: () => {} });
    const slot = grid.querySelector('.bg-slot[data-slot="mod0"]');
    return left === '75%' && cards.querySelectorAll('.tray-cards .tray-card .modcard.mc-compact').length === 1 && !cards.querySelector('.tray-mod') &&
      pills.querySelectorAll('.tray-mod').length === 1 && !pills.querySelector('.tray-card') &&
      slot.getAttribute('data-pol') === 'AP_ATTACK' && !!slot.querySelector('.bg-hole .bg-hole-pol') && grid.querySelector('.bg-slot[data-slot="mod1"]').getAttribute('data-pol') === '';
  });
  T('Upgrade screen like the game (s57): a mod on the other benches grows into its open card while pointed at, and goes away after', () => {
    const serration = { name: 'Serration', uniqueName: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', rarity: 'UNCOMMON', polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 10 };
    const slot = modGrows(el('button', { title: 'old tip' }, modCard(serration, 10, { compact: true, width: 118 })), serration, 10);
    document.body.append(slot);
    slot.dispatchEvent(new MouseEvent('mouseenter'));
    // (2026-12-19) it waits for the pointer to rest (PANTHEON_TIP_DELAY): none at once; the wait cut short here
    const early = !document.querySelector('.card-float');
    cardFloat.flush();
    const open = early && !!document.querySelector('.card-float .modcard.mc-open');
    slot.dispatchEvent(new MouseEvent('mouseleave'));
    const gone = !document.querySelector('.card-float');
    slot.remove();
    return open && gone && !slot.hasAttribute('title') && !slot.querySelector('.modcard').hasAttribute('title');
  });
  T('Upgrade screen like the game (s57): a changed stat reads "was ▸ now"; an unchanged one is its value alone; REMOVE ALL asks first, in the game\'s words, and the question goes away on either answer', () => {
    const t = v => String(v), changed = wasNow(370, 740, t), same = wasNow(370, 370, t), unknown = wasNow(null, 5, t), down = wasNow(100, 80, t);
    const btn = removeAllButton(() => {});
    document.body.append(btn);
    btn.click();
    const dlg = document.querySelector('.game-confirm'), text = dlg ? dlg.querySelector('.gc-text').textContent : '', hasOk = !!(dlg && dlg.querySelector('.gc-ok'));
    if (dlg) [...dlg.querySelectorAll('.gc-btn')].find(b => b.textContent === 'CANCEL').click();
    const goneAfterCancel = !document.querySelector('.game-confirm');
    btn.click();
    const dlg2 = document.querySelector('.game-confirm');
    if (dlg2) dlg2.querySelector('.gc-ok').click();
    const goneAfterOk = !!dlg2 && !document.querySelector('.game-confirm');
    btn.remove();
    return changed.textContent === '370▸740' && changed.querySelector('.stat-was').textContent === '370' && same === '370' && unknown === '5' && down.classList.contains('stat-down') &&
      /remove all the installed mods in the current config\?$/.test(text) && hasOk && goneAfterCancel && goneAfterOk;
  });
  T('Page rule: charts keep their colours and bar lengths under it', () => {
    const ring = K.scoreRing(5, 10, { label: 'x' }), arc = ring.querySelectorAll('circle')[1];
    const bars = K.bars([{ label: 'Heat', value: 3, colour: K.damageColour('Heat') }, { label: 'Cold', value: 1 }]), marks = bars.querySelectorAll('svg rect:nth-of-type(2)');
    const stack = K.stackedBar([{ label: 'a', value: 3 }, { label: 'b', value: 1 }]), parts = stack.querySelectorAll('svg rect:not(.ch-rail)'), key = stack.querySelector('.ch-swatch');
    const spark = K.sparkline([1, 3, 2]).querySelector('polyline');
    return !!arc && arc.style.stroke !== '' && marks.length === 2 && marks[0].style.fill === 'var(--dmg-Heat)' && marks[1].style.fill === 'var(--ch-1)' &&
      parts.length === 2 && parts[1].style.fill === 'var(--ch-2)' && parts[1].style.width !== '' && key.style.background !== '' && spark.style.stroke !== '';
  });
  T('Charts: bars are measured against the longest (or a given top); nothing is drawn for a missing or negative value', () => {
    const s = K.barShares([{ value: 50 }, { value: 200 }, { value: -4 }, { value: null }]), t = K.barShares([{ value: 7.5 }, { value: 12 }], 10), z = K.barShares([{ value: 0 }]);
    return s.join() === '0.25,1,0,0' && t.join() === '0.75,1' && z.join() === '0';
  });
  T('Charts: a stacked bar\'s parts fill the whole in order, each with the next series colour; a seventh part folds into Other', () => {
    const s = K.stackShares([{ label: 'a', value: 60 }, { label: 'b', value: 30 }, { label: 'c', value: 10 }]);
    const part = K.stackShares([{ label: 'a', value: 25 }], 100);
    const many = K.stackShares(Array.from({ length: 9 }, (_, i) => ({ label: 'p' + i, value: 10 })));
    return s.map(p => p.share.toFixed(2)).join() === '0.60,0.30,0.10' && s.map(p => p.start.toFixed(2)).join() === '0.00,0.60,0.90' && s[0].colour === 'var(--ch-1)' && s[2].colour === 'var(--ch-3)' &&
      part[0].share === 0.25 && many.length === 6 && many[5].label === 'Other' && many[5].value === 40 && many[5].colour === 'var(--ch-other)' && many[4].colour === 'var(--ch-5)' &&
      K.seriesColour(6) === 'var(--ch-other)' && K.damageColour('Heat') === 'var(--dmg-Heat)' && K.damageColour('Nope') === null;
  });
  T('Charts: a score ring fills to value / max and never past it; a missing score is an empty ring', () => {
    const r = 10, len = 2 * Math.PI * r, half = K.ringArc(5, 10, r), over = K.ringArc(14, 10, r), none = K.ringArc(null, 10, r);
    return half.share === 0.5 && half.dash.split(' ')[0] === (len / 2).toFixed(2) && over.share === 1 && none.share === 0 && K.ringArc(-2, 10, r).share === 0;
  });
  T('Charts: a sparkline runs left to right inside its box, highest value at the top; a flat row sits in the middle', () => {
    const p = K.sparkPoints([1, 3, 2], 80, 20, 3), flat = K.sparkPoints([5, 5], 80, 20, 3), one = K.sparkPoints([4], 80, 20, 3);
    return p.length === 3 && p[0].join() === '3,17' && p[1].join() === '40,3' && p[2].join() === '77,10' && flat.every(q => q[1] === 10) && one[0].join() === '40,10' && K.sparkPoints([], 80, 20).length === 0 && K.sparkPoints([1, NaN, 2], 80, 20).length === 2;
  });
  T('Charts: numbers are written whole when whole, to one decimal otherwise, with thousands grouped', () =>
    K.fmtValue(412.64) === '412.6' && K.fmtValue(288) === '288' && K.fmtValue(12345.5, ' cr') === '12,345.5 cr' && K.fmtValue(0.256) === '0.26' && K.fmtValue(null) === '—' && K.fmtValue(62, '%') === '62%');
  T('Build grid: a card is a button that opens its slot; the polarity under it is a button with the polarities to pick', () => {
    let opened = null, set = null;
    const g = buildGrid({ kind: 'gun', mods: [null, null], arcanes: [null], polarities: { mods: ['AP_ATTACK'] }, onSlot: k => { opened = k; }, onPolarity: (k, p) => { set = k + ':' + p; } });
    document.body.append(g);
    const slot = g.querySelector('[data-slot="mod0"]'), face = slot.querySelector('button.bg-face'), pol = slot.querySelector('button.bg-polbtn');
    face.click(); pol.click();
    const picks = [...slot.querySelectorAll('.bg-polpick')];
    const noPolOnArcane = !g.querySelector('[data-slot="arcane0"] .bg-polbtn');
    const any = picks.find(n => /omni|any/i.test(n.textContent)) || picks[picks.length - 1]; any.click();
    pol.click(); const open1 = !!slot.querySelector('.bg-polmenu'); pol.click(); const shut = !slot.querySelector('.bg-polmenu');
    g.remove();
    return opened === 'mod0' && picks.length === PantheonCapacity.PICKABLE.length + 1 && /^mod0:AP_/.test(set) && noPolOnArcane && open1 && shut;
  });
  T('Slot overlay: shows what it is given, Done and Escape close it and tell the page, close() does not', () => {
    let told = 0;
    slotOverlay.show(slotOverlayContent('Mod 1', null, el('div', { class: 'bench-card' }, el('select', { 'aria-label': 'Mod' }))), () => { told++; });
    const d = document.querySelector('dialog.slot-overlay'), open1 = d.open && d.querySelector('h3').textContent === 'Mod 1';
    d.querySelector('.slot-overlay-head button').click();
    const afterDone = !d.open && told === 1;
    slotOverlay.show([el('p', {}, 'x')], () => { told++; }); d.dispatchEvent(new Event('cancel', { cancelable: true }));
    const afterEsc = !d.open && told === 2;
    slotOverlay.show([el('p', {}, 'x')], () => { told++; }); d.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    const afterBeside = !d.open && told === 3;
    slotOverlay.show([el('p', {}, 'x')], () => { told++; }); slotOverlay.close();
    return open1 && afterDone && afterEsc && afterBeside && !slotOverlay.isOpen() && told === 3;
  });
  T('Mod card: a look with no side light (Amalgam) draws no stray word in its place', () => {
    const c = modCard(mod('Amalgam Serration', '/Lotus/Upgrades/Mods/DualSource/Rifle/SerratedRushMod', 'RARE'), 2, { compact: true });
    return !/null|undefined/.test(c.textContent) && c.querySelectorAll('.mc-side').length === 0 && !!c.querySelector('.mc-top');
  });
  T('Rank pips: a pip gives its own rank; the first pip clicked again at rank 1 gives rank 0', () =>
    pipRank(3, 0) === 3 && pipRank(3, 3) === 3 && pipRank(10, 2) === 10 && pipRank(1, 0) === 1 && pipRank(1, 1) === 0 && pipRank(1, 5) === 1);
  T('Slot picker: every fitting card in the rows; a click picks one; the one in the slot has pips that set its rank, none past your own', () => {
    const cham = mod('Galvanized Chamber', '/Lotus/Upgrades/Mods/Rifle/WeaponFireIterationsSPMod', 'RARE', { fusionLimit: 10 });
    const items = [{ id: serration.uniqueName, item: serration }, { id: cham.uniqueName, item: cham, max: 4 }, { id: 'riven', name: 'Riven mod', rankless: true, card: el('div', {}, 'riven') }];
    let picked = 'none', ranked = [];
    const draw = cur => slotPicker({ kind: 'mod', label: 'mod slot 1', items, current: cur, onPick: id => { picked = id; }, onRank: r => { ranked.push(r); } });
    const empty = draw(null), tiles = empty.querySelectorAll('.sp-item');
    tiles[0].querySelector('.sp-card').click();
    const first = picked === serration.uniqueName && tiles.length === 3 && empty.querySelectorAll('.sp-pip').length === 0 && !empty.querySelector('[aria-label^="Empty"]');
    const one = draw({ id: serration.uniqueName, rank: 1 }), pips = one.querySelectorAll('.sp-on .sp-pip');
    pips[6].click(); pips[0].click(); one.querySelector('[aria-label^="Empty"]').click();
    const lit = one.querySelectorAll('.sp-pip.on').length;
    const zero = draw({ id: serration.uniqueName, rank: 0 }); zero.querySelectorAll('.sp-pip')[0].click();
    const capped = draw({ id: cham.uniqueName, rank: 4 }), cp = [...capped.querySelectorAll('.sp-pip')];
    const riven = draw({ id: 'riven', rank: 8 });
    return first && pips.length === 10 && lit === 1 && ranked.join() === '7,0,1' && picked === null &&
      cp.length === 10 && cp.filter(x => x.disabled).length === 6 && !cp[3].disabled && cp[4].disabled &&
      riven.querySelectorAll('.sp-pip').length === 0 && riven.querySelector('.sp-on').textContent.includes('riven');
  });
  T('Slot picker: the box finds by name or effect; the overlay keeps what was typed when the same slot is drawn again, not for another slot', () => {
    const cham = mod('Galvanized Chamber', '/Lotus/Upgrades/Mods/Rifle/WeaponFireIterationsSPMod', 'RARE', { levelStats: [{ stats: ['+80% Multishot'] }] });
    const make = label => slotPicker({ kind: 'mod', label, items: [{ id: 'a', item: serration }, { id: 'b', item: cham }], current: null, onPick: () => {}, onRank: () => {} });
    const p = make('mod slot 1'), find = p.querySelector('.sp-find');
    find.value = 'multishot'; find.dispatchEvent(new Event('input'));
    const shown = [...p.querySelectorAll('.sp-item')].filter(t => !t.hidden).map(t => t.dataset.id).join(), count = p.querySelector('.sp-count').textContent;
    find.value = 'damage serr'; find.dispatchEvent(new Event('input'));
    const byEffect = [...p.querySelectorAll('.sp-item')].filter(t => !t.hidden).map(t => t.dataset.id).join();
    slotOverlay.show(slotOverlayContent('Slot 1', null, p), null);
    slotOverlay.show(slotOverlayContent('Slot 1', null, make('mod slot 1')), null);
    const d = document.querySelector('dialog.slot-overlay'), kept = d.querySelector('.sp-find').value;
    slotOverlay.show(slotOverlayContent('Slot 2', null, make('mod slot 2')), null);
    const fresh = d.querySelector('.sp-find').value;
    slotOverlay.close();
    return shown === 'b' && count === '1 of 2 shown' && byEffect === 'a' && kept === 'damage serr' && fresh === '';
  });
  T('Build grid: slots of something else (a weapon\'s Warframe aura and arcanes) are a row of their own, empty or filled, and open like the others', () => {
    let opened = null;
    const arc = { name: 'Arcane Avenger', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Defensive/CritChanceOnDamage', rarity: 'RARE', levelStats: Array.from({ length: 6 }, () => ({ stats: ['x'] })) };
    const g = buildGrid({ kind: 'gun', mods: [{ mod: serration, rank: 3, polarity: '' }], arcanes: [null], onSlot: k => { opened = k; }, onPolarity: () => {},
      more: { title: 'From your Warframe', slots: [{ key: 'frameaura', label: 'Warframe aura', mod: null, rank: 0 }, { key: 'framearcane0', label: 'Warframe arcane 1', arcane: arc, rank: 2 }, { key: 'framearcane1', label: 'Warframe arcane 2', arcane: null, rank: 0 }] } });
    const row = g.querySelector('.bg-more'), slots = row.querySelectorAll('.bg-slot');
    slots[2].querySelector('button.bg-face').click();
    return slots.length === 3 && row.querySelector('.bg-more-title').textContent === 'From your Warframe' && slots[0].classList.contains('bg-empty') && !slots[1].classList.contains('bg-empty') &&
      !!slots[1].querySelector('.arcane-card') && !row.querySelector('.bg-polbtn') && opened === 'framearcane1' && slots[0].querySelector('.bg-label').textContent === 'Warframe aura' &&
      slots[0].querySelector('button.bg-face').getAttribute('aria-label') === 'Warframe aura: empty' && !!g.openCard('framearcane0') && g.openCard('frameaura') === null &&
      !g.querySelector('[data-slot="mod0"] .modcard').hasAttribute('title') && !buildGrid({ kind: 'gun', mods: [] }).querySelector('.bg-more');
  });
  T('Fittings: an Incarnon adapter is told from the item\'s Incarnon mark or its evolution progress, and has a chip only on a weapon that takes one', () => {
    const A = window.PantheonAccount, f = e => A.fittings(e).incarnon;
    const on = fittingsStrip({ features: ['Incarnon'], forma: 0, polarity: [] }, 'primary', { incarnon: { id: null, name: 'Braton Incarnon Genesis' } });
    const off = fittingsStrip({ features: [], forma: 0, polarity: [] }, 'primary', { incarnon: { id: null, name: 'Braton Incarnon Genesis' } });
    const none = fittingsStrip({ features: ['Incarnon'], forma: 0, polarity: [] }, 'primary');
    return f({ features: ['Incarnon'] }) === true && f({ features: [], incarnonRank: 0 }) === true && f({ features: ['Exilus'], incarnonRank: null }) === false && f(null) === false &&
      !!on.querySelector('.fit-incarnon:not(.fit-off)') && /fitted/.test(on.querySelector('.fit-incarnon').title) && !!off.querySelector('.fit-incarnon.fit-off') && !none.querySelector('.fit-incarnon');
  });
  T('Set mods: the crest wears the frame\'s colour, the set\'s bonuses show under the open card with the build\'s pieces marked, and the text keeps one size', () => {
    const B = window.PantheonBlocks;
    const sets = [{ uniqueName: '/Lotus/Upgrades/Mods/Sets/Vigilante/VigilanteSetMod', numUpgradesInSet: 6, stats: ['5% chance to enhance Critical Hits from Primary Weapons', '10% chance to enhance Critical Hits from Primary Weapons', '15% chance', '20% chance', '25% chance', '30% chance'] }];
    const vig = (name, rarity) => ({ name, uniqueName: '/Lotus/Upgrades/Mods/Sets/Vigilante/' + name.replace(/ /g, ''), rarity, modSet: sets[0].uniqueName, polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 5, levelStats: [{ stats: ['+10% Multishot'] }] });
    const gold = vig('Vigilante Armaments', 'RARE'), silver = vig('Vigilante Fervor', 'UNCOMMON'), plain = { name: 'Serration', uniqueName: '/Lotus/Upgrades/Mods/Rifle/Serration', rarity: 'UNCOMMON', baseDrain: 4, fusionLimit: 10, levelStats: [{ stats: ['+15% Damage'] }] };
    const info = B.setBonus(gold, sets), panel = setBonusPanel(gold, 2, sets);
    const g = buildGrid({ kind: 'gun', mods: [{ mod: gold, rank: 0 }, { mod: silver, rank: 0 }, { mod: plain, rank: 0 }], sets, setPieces: { [sets[0].uniqueName]: 1 }, onSlot: () => {} });
    const face = g.querySelector('[data-slot="mod0"]'), node = face.closest('.bg-slot') || face.parentNode;
    node.dispatchEvent(new Event('mouseenter'));
    const pop = g.querySelector('.bg-pop'), open = modCard(gold, 0, {});
    const ok = info.name === 'Vigilante Set' && info.max === 6 && info.lines.length === 6 && B.setBonus(plain, sets) === null && setBonusPanel(plain, 1, sets) === null &&
      panel.querySelectorAll('.mc-setinfo-line').length === 6 && panel.querySelector('.mc-setinfo-on').textContent.startsWith('2') && /2 \/ 6/.test(panel.textContent) &&
      // The grid counts its own two pieces and the one said to be on other gear.
      !!pop && pop.querySelector('.mc-setinfo-on').textContent.startsWith('3') &&
      !!modCard(gold, 0, {}).querySelector('img.mc-header.mc-header-gold') && !!modCard(silver, 0, { compact: true }).querySelector('img.mc-header.mc-header-silver') && !modCard(plain, 0, {}).querySelector('.mc-header') &&
      open.querySelector('.mc-text').className === 'mc-text' && typeof open.scrollText.start === 'function' && !modCard(gold, 0, { compact: true }).scrollText;
    if (pop) { const c = pop.querySelector('.modcard'); if (c && c.scrollText) c.scrollText.stop(); }
    return ok;
  });
  T('Card frames: every frame part, crest, star and arcane device is asked for up front, once (a Riven\'s among them)', () => {
    const n = warmCoreCards(), again = warmCoreCards();
    const parts = Object.values(P.MOD_LOOKS).reduce((a, l) => a + l.length, 0);
    return n === parts + P.MOD_HEADERS.length + P.ARCANE_BACKS.length + 4 && again === n && P.MOD_LOOKS.riven.includes('frametop') && P.MOD_LOOKS.riven.includes('framebottom') &&
      !!modCard(mod('Rifle Riven Mod', '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', 'COMMON'), 8, { compact: true }).querySelector('img.mc-top[src$="mod-riven-frametop.png"]');
  });
  // s46: an Archon shard's card says what the shard gives in numbers (wiki "Archon Shard").
  T('Archon shards: what each gives, in numbers, for a plain and a tauforged one; an unknown buff keeps its name', () => {
    const B = window.PantheonBlocks, g = (colour, stat, tauforged) => B.shardGives({ colour, stat, tauforged }).words;
    const card = shardCard({ colour: 'Amber', stat: 'Casting Speed', tauforged: true }), odd = shardCard({ colour: 'Amber', stat: 'Something New' });
    return g('Crimson', 'Ability Strength') === '+10% Ability Strength' && g('Crimson', 'Ability Strength', true) === '+15% Ability Strength' && g('Crimson', 'Primary Status Chance') === '+25% status chance on primary weapons' &&
      g('Crimson', 'Melee Critical Damage', true) === '+37.5% melee critical damage' && g('Azure', 'Health Max') === '+150 health' && g('Azure', 'Health Regen', true) === '+7.5 health a second' && g('Azure', 'Armor Max') === '+150 armour' &&
      g('Amber', 'Casting Speed') === '+25% Casting Speed' && g('Amber', 'Parkour Velocity', true) === '+22.5% Parkour Velocity' && /^\+100% effectiveness of Health Orbs/.test(g('Amber', 'Health Orb Effectiveness')) &&
      /Toxin status effects deal \+30%/.test(g('Emerald', 'Toxin Status Damage')) && /^\+2 health/.test(g('Emerald', 'Health on Toxin damage')) && /^\+2 to the most stacks/.test(g('Emerald', 'Corrosive Status Stacks')) &&
      /^\+5 shields per kill with Blast/.test(g('Topaz', 'Shields on Blast kills')) && /to \+75%$/.test(g('Topaz', 'Secondary Critical Chance on Heat kills', true)) &&
      /^\+30% Electricity damage on primary/.test(g('Violet', 'Primary Electricity Damage')) && /^Health pickups give \+20% energy/.test(g('Violet', 'Energy from Health pickups')) &&
      // every buff by Pantheon's name for it, and by the game's own name with spaces in (as older saved builds hold them)
      Object.entries({ Azure: ['Health Max', 'Shield Max', 'Energy Max', 'Armor Max', 'Health Regen', 'Armour Max', 'Regen'], Crimson: ['Melee Critical Damage', 'Primary Status Chance', 'Secondary Critical Chance', 'Ability Duration', 'Ability Strength', 'Melee Crit Damage', 'Secondary Crit Chance'],
        Amber: ['Energy on Spawn', 'Health Orb Effectiveness', 'Energy Orb Effectiveness', 'Casting Speed', 'Parkour Velocity', 'Starting Energy', 'Globe Effect Health', 'Globe Effect Energy'],
        Topaz: ['Health on Blast kills', 'Shields on Blast kills', 'Secondary Critical Chance on Heat kills', 'Ability Damage on Radiation', 'HPBoost From Impact', 'Blast Proc', 'Weapon Crit Boost From Heat', 'Radiation Damage Boost'],
        Violet: ['Ability Damage on Electricity', 'Primary Electricity Damage', 'Melee Critical Damage', 'Energy from Health pickups', 'Electric Damage Boost', 'Electric Damage', 'Crit Damage Boost', 'Equilibrium'],
        Emerald: ['Toxin Status Damage', 'Health on Toxin damage', 'Ability Damage on Corrosive', 'Corrosive Status Stacks', 'Toxin Damage', 'Toxin Heal', 'Corrosive Damage Boost', 'Corrosive Stack'] })
        .every(([colour, names]) => names.every(n => B.shardGives({ colour, stat: n }).known)) &&
      g('Azure', 'Regen') === '+5 health a second' && /^\+1 max health per kill/.test(g('Topaz', 'HPBoost From Impact')) && /^\+5 shields/.test(g('Topaz', 'Blast Proc')) && /Radiation status$/.test(g('Topaz', 'Radiation Damage Boost')) &&
      /Electricity status$/.test(g('Violet', 'Electric Damage Boost')) && /^\+30% Electricity damage on primary/.test(g('Violet', 'Electric Damage')) && /^\+25% melee critical damage, doubled/.test(g('Violet', 'Crit Damage Boost')) && /^Health pickups/.test(g('Violet', 'Equilibrium')) &&
      /^\+2 health/.test(g('Emerald', 'Toxin Heal')) && /Toxin status effects deal/.test(g('Emerald', 'Toxin Damage')) && /Corrosive status$/.test(g('Emerald', 'Corrosive Damage Boost')) && /^\+2 to the most stacks/.test(g('Emerald', 'Corrosive Stack')) &&
      B.shardGives({ colour: 'Amber', stat: 'Something New' }).known === false && g('Amber', 'Something New') === 'Something New' && B.shardGives(null).words === '' &&
      /\+37\.5% Casting Speed/.test(card.textContent) && /Tauforged: half as much again/.test(card.textContent) && /Something New/.test(odd.textContent) && /no numbers for this buff/.test(odd.textContent);
  });
  T('a page of sections sorted under sub-tabs by their titles: what is before the first sorted section stays above, the rest goes after; a title can be matched by a pattern; an empty tab says so; a page with nothing to sort is returned as it is (s48)', () => {
    const sec = (title, text) => el('section', { class: 'section' }, el('h2', {}, title), el('p', {}, text));
    const lead = el('p', {}, 'lead'), how = el('details', {}, 'how'), odd = sec('Something else', 'x');
    const parts = [lead, sec('Last mission', 'a'), sec('Summary', 'b'), sec('Missions (newest 100 of 240)', 'c'), odd, how];
    const out = sectionsToTabs('test-sorted', parts, [{ id: 'last', label: 'Last', titles: ['Last mission'] }, { id: 'sum', label: 'Sums', titles: ['Summary', /^Missions/], count: 2 }, { id: 'none', label: 'None', titles: ['Nothing'], empty: 'Nothing yet.' }]);
    const wrap = out[1], tabs = [...wrap.querySelectorAll('[role=tab]')], panel = wrap.querySelector('[role=tabpanel]');
    tabs[0].click();   // (the tab shown first is the one remembered from an earlier run: the test picks its own)
    const first = panel.textContent;
    tabs[1].click(); const second = [...panel.querySelectorAll('h2')].map(h => h.textContent).join('|');
    tabs[2].click(); const third = panel.textContent;
    const same = [el('p', {}, 'only text'), sec('Unknown', 'y')];
    return out.length === 4 && out[0] === lead && out[2] === odd && out[3] === how && tabs.length === 3 && /Last mission/.test(first) && second === 'Summary|Missions (newest 100 of 240)' && third === 'Nothing yet.' &&
      /2/.test(tabs[1].textContent) && sectionsToTabs('test-sorted-2', same, [{ id: 'a', label: 'A', titles: ['Last mission'] }]) === same;
  });

  T('Clear selection: the button is there only while something is picked, clears through the place, and a view\'s spot follows', () => {
    const state = { pick: '', cleared: 0 };
    clearPlace({ id: 'test-place', label: 'A made-up view', picked: () => !!state.pick, clear: () => { state.pick = ''; state.cleared++; }, pick: async () => { state.pick = 'x'; } });
    const none = clearSelection('test-place'), unknown = clearSelection('no-such-place');
    state.pick = 'Braton';
    const b = clearSelection('test-place'), spot = clearSelectionSpot('test-place');
    const shown = spot.querySelectorAll('button').length;
    b.click();
    spot.refresh();
    clearPlace({ id: 'test-place', label: 'Again', picked: () => { throw new Error('broken'); }, clear: () => {}, pick: async () => {} });
    const broken = clearSelection('test-place'), count = clearPlaces.filter(p => p.id === 'test-place').length;
    clearPlaces.splice(clearPlaces.findIndex(p => p.id === 'test-place'), 1);
    return none === null && unknown === null && b.tagName === 'BUTTON' && b.dataset.clear === 'test-place' && /Clear selection/.test(b.textContent) && shown === 1 &&
      state.pick === '' && state.cleared === 1 && spot.querySelectorAll('button').length === 0 && broken === null && count === 1;
  });

  T('Clear selection: every place on this page has what the shared block needs, and the Warframe bench empties itself', () => {
    const ok = clearPlaces.every(p => p.id && p.label && typeof p.picked === 'function' && typeof p.clear === 'function' && typeof p.pick === 'function');
    const ids = clearPlaces.map(p => p.id);
    const keepFrame = frameForge.frameId, keepMods = frameForge.mods;
    frameForge.frameId = '/Test/Powersuits/Alpha'; frameForge.mods = [{ id: 'x', rank: 1 }];
    const framePicked = clearPlaces.find(p => p.id === 'heph-frame').picked();
    clearPlaces.find(p => p.id === 'heph-frame').clear();
    const frameEmpty = frameForge.frameId === '' && frameForge.mods.every(m => m === null) && !clearPlaces.find(p => p.id === 'heph-frame').picked();
    frameForge.frameId = keepFrame; frameForge.mods = keepMods;
    return ok && ids.includes('heph-frame') && framePicked && frameEmpty;
  });
  // (s54) Home, with an account loaded, showed the word "null" under its heading: its "no account" line was null.
  T('A page: an empty entry in what a page returns is left out, never written as the word "null"', () => {
    const box = document.createElement('div'), kept = pageNodes([el('h1', {}, 'Page'), null, undefined, false, 'text', el('p', {}, 'line')]);
    box.replaceChildren(...kept);
    return kept.length === 3 && box.textContent === 'Pagetextline' && pageNodes(el('p', {}, 'one')).length === 1 && pageNodes([]).length === 0 && pageNodes(null).length === 0;
  });

  // (s57) Drag and drop: the one rule every bench uses. A made-up build: two mod slots, an Exilus slot that takes only
  // 'ex' mods, and a tray that knows 'a', 'b', 'ex' and 'c'.
  const dropBuild = () => {
    const b = { mod0: { id: 'a', rank: 5 }, mod1: null, exilus: null };
    const o = { keys: ['mod0', 'mod1', 'exilus'], get: k => b[k], set: (k, v) => { b[k] = v; },
      fits: (k, s) => k !== 'exilus' || s.id === 'ex', make: id => (['a', 'b', 'ex', 'c'].includes(id) ? { id, rank: 3 } : null) };
    return { b, o };
  };
  T('drag and drop: two slots swap; a slot moves onto an empty one; the Exilus slot refuses a mod it does not take, and nothing changes', () => {
    const D = window.PantheonBlocks.dropIntoSlots;
    const one = dropBuild(); const moved = D('mod1', { slot: 'mod0' }, one.o);
    const two = dropBuild(); two.b.mod1 = { id: 'b', rank: 1 }; const swapped = D('mod1', { slot: 'mod0' }, two.o);
    const three = dropBuild(); const refused = D('exilus', { slot: 'mod0' }, three.o);
    const four = dropBuild(); four.b.exilus = { id: 'ex', rank: 1 }; four.b.mod1 = { id: 'b', rank: 1 }; const back = D('exilus', { slot: 'mod1' }, four.o);
    return moved && one.b.mod0 === null && one.b.mod1.id === 'a'
      && swapped && two.b.mod0.id === 'b' && two.b.mod1.id === 'a'
      && !refused && three.b.mod0.id === 'a' && three.b.exilus === null
      && !back && four.b.exilus.id === 'ex' && four.b.mod1.id === 'b';
  });
  T('drag and drop: a mod from the tray goes in at its rank and comes off the slot that held it; an unknown one, a drop on its own slot and a slot outside the build do nothing; dropping on the tray takes it off', () => {
    const D = window.PantheonBlocks.dropIntoSlots;
    const one = dropBuild(); const put = D('mod1', { item: 'c' }, one.o);
    const two = dropBuild(); const again = D('mod1', { item: 'a' }, two.o);
    const three = dropBuild(); const unknown = D('mod1', { item: 'zzz' }, three.o), self = D('mod0', { slot: 'mod0' }, three.o), outside = D('arcane0', { item: 'a' }, three.o);
    const four = dropBuild(); const off = D(null, { remove: 'mod0' }, four.o), offEmpty = D(null, { remove: 'mod1' }, four.o);
    return put && one.b.mod1.id === 'c' && one.b.mod1.rank === 3 && one.b.mod0.id === 'a'
      && again && two.b.mod0 === null && two.b.mod1.id === 'a'
      && !unknown && !self && !outside && three.b.mod0.id === 'a' && three.b.mod1 === null
      && off && four.b.mod0 === null && !offEmpty;
  });
  // (2026-12-19, display audit) The words in a ring's middle fit inside it: Kairos's world dials showed "er a mir" of
  // "under a minute" and "3h 11m" ran over the ring.
  T('Charts: the words in a ring fit inside it, never under 10 px', () => {
    const fits = (text, size) => {
      const ring = K.scoreRing(50, 100, { size, text }), t = ring.querySelector('text'), c = ring.querySelector('circle');
      const px = Number(t.getAttribute('font-size')), r = Number(c.getAttribute('r')), w = Number(c.getAttribute('stroke-width'));
      return px >= 10 && (px * 0.58 * text.length <= 2 * r - w || px === 10);
    };
    return fits('18m', 64) && fits('3h 11m', 64) && fits('1d 13h', 58) && fits('100', 72)
      && Number(K.scoreRing(7, 10).querySelector('text').getAttribute('font-size')) === Math.round(72 * 0.3);
  });
  // (2026-12-19, display audit) DE's text with a number only the game fills in (Health Conversion's |ARMOUR| and
  // |STACKS|, Phoenix Spirit's |PERCENT|) shows "?" on its card, never the raw marker; colour tags still go.
  T('Blocks: a mod card shows "?" for a number DE fills in only in the game, never |ARMOUR|', () => {
    const hc = { name: 'Health Conversion', uniqueName: '/Lotus/Upgrades/Mods/Warframe/HealthConversion', rarity: 'RARE', baseDrain: 4, fusionLimit: 0,
      levelStats: [{ stats: ['Health Orbs grant |ARMOUR| Armor, stacking up to |STACKS|x. Taking damage will consume a stack after |DURATION|s.'] }] };
    const ps = { name: 'Phoenix Spirit', levelStats: [{ stats: ['<DT_FIRE_COLOR>Elemental Damage increased by |PERCENT|%.'] }] };
    const a = B.modCardModel(hc, 0, {}).lines.join(' '), b = B.statLines(ps, 0).join(' ');
    return !/\|/.test(a + b) && /grant \? Armor, stacking up to \?x/.test(a) && b === 'Elemental Damage increased by ?%.'
      && B.deText('Press |PERCENT| or <DT_FIRE>Heat') === 'Press ? or Heat' && B.deText('a | b') === 'a | b';
  });
  // (Bug hunt 5) A key DE names with the same markers is said in words, not "?": Sirius & Orion's Celestial Clash.
  T('Blocks: an ability\'s keys (|LEFT_ATTACK|, |RIGHT_ATTACK|) are said in words, a number left out is still "?"', () =>
    B.deText('|LEFT_ATTACK| Sirius attacks |RIGHT_ATTACK| Orion attacks') === '[Left click] Sirius attacks [Right click] Orion attacks'
      && B.deText('Hold |MELEE| for |SECONDS|s') === 'Hold [Melee] for ?s');
  // (2026-12-19, display audit) A card pointed at inside a modal dialog (the slot picker) is drawn in the dialog: on the
  // page's body it was under the dialog's top layer and never seen.
  T('Blocks: a mod pointed at in a modal dialog grows into its open card inside the dialog, above it', () => {
    const serration = { name: 'Serration', uniqueName: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', rarity: 'UNCOMMON', polarity: 'AP_ATTACK', baseDrain: 4, fusionLimit: 10 };
    const d = el('dialog', {}), slot = modGrows(el('button', {}, modCard(serration, 10, { compact: true, width: 118 })), serration, 10);
    d.append(slot); document.body.append(d);
    try {
      if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
      slot.dispatchEvent(new MouseEvent('mouseenter')); cardFloat.flush();
      const f = document.querySelector('.card-float');
      return !!f && d.contains(f) && pantheonLayerOf(slot) === d && pantheonLayerOf(document.body.firstElementChild) === document.body;
    } finally { cardFloat.hide(); if (d.open && d.close) d.close(); d.remove(); }
  });
  // (Bug hunt 5) Thoth's filled grade letters were the page's light text on light fills (S at 1.1 : 1 in Quiet). Each
  // letter, in every theme, against its own fill, as the browser works them out from the real style sheets.
  T('Blocks: a grade letter and a filled pill read at 4.3 : 1 or more on their fills in every theme', () => new Promise((done, fail) => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:absolute;left:-9999px;width:200px;height:200px';
    document.body.append(f);
    const d = f.contentDocument;
    d.open(); d.write('<!DOCTYPE html><html><head><link rel="stylesheet" href="' + new URL('../../app/css/themes.css', location.href) + '"><link rel="stylesheet" href="' + new URL('../../app/css/pantheon.css', location.href) + '"><link rel="stylesheet" href="' + new URL('../../app/css/parts.css', location.href) + '"></head><body></body></html>'); d.close();
    const rgb = s => { const n = (String(s).match(/[\d.]+/g) || []).map(Number); return String(s).startsWith('color(') ? n.slice(0, 3).map(x => x * 255) : n.slice(0, 3); };
    const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    f.onload = () => {
      try {
        const bad = [];
        for (const theme of ['vitruvian', 'pantheon', 'nocturne', 'dune', 'tide', 'wash', 'quiet', 'y1999']) {
          d.documentElement.setAttribute('data-theme', theme);
          // (and the filled pills: bad, warn, fine)
          for (const g of ['S', 'A', 'B', 'C', 'D', 'F', 'split', 'pill th-bad', 'pill th-warn', 'pill th-fine']) {
            const s = d.createElement('span'); s.className = g.startsWith('pill') ? 'th-' + g : 'th-letter th-l-' + g; s.textContent = g; d.body.append(s);
            const cs = f.contentWindow.getComputedStyle(s), r = ratio(rgb(cs.color), rgb(cs.backgroundColor));
            if (!(r >= 4.3)) bad.push(theme + ' ' + g + ' ' + r.toFixed(2));
            s.remove();
          }
        }
        // the Spiral Forecast's "this week" and its dates, on a week and on this week
        for (const now of ['', ' now']) {
          const w = d.createElement('div'); w.className = 'sf-week' + now; const s = d.createElement('span'); s.className = 'sf-when'; s.textContent = 'this week'; w.append(s); d.body.append(w);
          const r = ratio(rgb(f.contentWindow.getComputedStyle(s).color), rgb(f.contentWindow.getComputedStyle(w).backgroundColor));
          if (!(r >= 4.5)) bad.push('Spiral date' + now + ' ' + r.toFixed(2));
          w.remove();
        }
        f.remove();
        if (bad.length) fail(new Error(bad.join(', '))); else done(true);
      } catch (e) { f.remove(); fail(e); }
    };
  }));
  // (Bug hunt 5) Kairos's empty circle (a world with no share) is as big as the 64 px ring beside it, so its name
  // and state are not 8 px higher than the others in the row.
  T('Kairos: the empty circle beside a 64 px ring is 64 px too', () => {
    const rd = p => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + p, false); x.send(); return x.responseText; };
    const js = rd('/js/kairos.js'), css = rd('/css/pantheon.css');
    return /el\('span', \{ class: 'clock-dial-none clock-dial-64'[^\n]*scoreRing\([^\n]*size: 64/.test(js) && /\.clock-dial-none\.clock-dial-64 \{ width: 64px; height: 64px; \}/.test(css);
  });
  // (Bug hunt 5) An Archimedea tip anchored by its bottom (the reward tip) and moved down into the stage keeps its
  // height: with its top set and its bottom still set it stretched instead.
  T('Archimedea: a tip anchored by its bottom is moved, not stretched, to lie inside the stage', () => {
    const rd = p => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + p, false); x.send(); return x.responseText.replace(/\r\n/g, '\n'); };
    const src = rd('/js/archimedea.js'), at = src.indexOf('function arTipKeep(');
    const arTipKeep = new Function(src.slice(at, src.indexOf('\n}\n', at) + 3) + '\nreturn arTipKeep;')();
    const stage = document.createElement('div'); stage.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;';
    const tip = document.createElement('div'); tip.style.cssText = 'position:absolute;left:100px;bottom:1000px;width:300px;';
    const body = document.createElement('div'); body.style.height = '200px'; tip.append(body); stage.append(tip);
    const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:-99999px;top:0;width:1920px;height:1080px;overflow:hidden;'; host.append(stage); document.body.append(host);
    try {
      arTipKeep(stage, tip);
      const r = tip.getBoundingClientRect(), s = stage.getBoundingClientRect();
      return Math.round(r.height) === 200 && Math.round(r.top - s.top) === 8;
    } finally { host.remove(); }
  });
  // (Index plan step 6) The codex card: picture, name, kind, state chips in the one order, one fact, a click opens the item page.
  T('Codex card: chips in the one order with their words, the fact, a click or Enter opens the page, a button on it keeps its own click', () => {
    const S = window.PantheonStates, opened = [];
    let goal = 0;
    const card = codexCard({ id: '/Lotus/Weapons/Tenno/Rifle/Braton', name: 'Braton', kind: 'Primary', states: { mastered: true, owned: true, levelling: null, mrLocked: 12 },
      fact: 'Rank 30', actions: [el('button', { type: 'button', onclick: () => { goal++; } }, 'Set as a goal')], open: () => opened.push('Braton') });
    const chips = [...card.querySelectorAll('.cx-chip')].map(c => c.textContent).join('|');
    card.querySelector('.cx-actions button').click();
    card.click();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const none = codexCard({ id: 'x', name: 'Something', states: ['notOwned'] });
    return chips === 'Owned|Mastered|Needs Mastery Rank 12' && card.querySelector('.cx-fact').textContent === 'Rank 30' && card.querySelector('.cx-kind').textContent === 'Primary' &&
      goal === 1 && opened.join() === 'Braton,Braton' && /Owned, Mastered/.test(card.getAttribute('aria-label')) && none.classList.contains('ars-new') && !card.classList.contains('ars-new') &&
      S.ordered(['spare', 'owned', 'nope', 'owned', 'vaulted']).join() === 'owned,vaulted,spare' && S.chipText('levelling', { rank: 12, max: 30 }) === 'Rank 12 of 30' && S.label('setAside') === 'Set aside' &&
      S.chipText('resurgence', true) === 'Vaulted \u00b7 at Varzia now' && S.chipText('resurgence', 1800000000000) === 'Vaulted \u00b7 at Varzia until ' + PantheonFormat.when(1800000000000, { day: 'numeric', month: 'short' }) && S.chipText('resurgence', 'x') === 'Vaulted \u00b7 at Varzia now' &&
      S.ordered(['resurgence', 'vaulted']).join() === 'vaulted,resurgence';
  });
  T('Codex card (resilience): any input is drawn; no name or a raw path reads "Unknown item" with the raw id in the hover; odd facts, marks, actions and states are left out', () => {
    const bad = [null, undefined, 5, 'x', [], {}, { id: '/Lotus/X/NewThing' }, { name: '/Lotus/X/Raw' }, { name: 'Made', fact: { a: 1 }, marks: 'no', actions: { x: 1 }, states: ['owned', 7, 'noSuchState'], kind: 3, custom: {}, open: 'no' }];
    const cards = bad.map(o => codexCard(o)), txt = c => c.textContent;
    return cards.every(c => c && c.classList.contains('codex-card') && !/undefined|NaN|null|\[object Object\]|\/Lotus\//.test(txt(c))) &&
      /Unknown item/.test(txt(cards[0])) && cards[6].getAttribute('aria-description') === '/Lotus/X/NewThing' && /Unknown item/.test(txt(cards[7])) &&
      /^Made/.test(txt(cards[8])) && cards[8].querySelectorAll('.cx-chip').length === 1 && !cards[8].querySelector('.cx-fact, .ars-marks, .cx-actions, .cx-kind, .ars-custom');
  });
  T('Panel state (resilience): loading, empty, stale and error drawn the same way; an odd state is an error; Try again only with a retry, and a failing retry stays quiet', () => {
    let tried = 0;
    const a = panelState({ state: 'loading', text: 'Reading the drop tables\u2026' }), b = panelState({ state: 'error', text: 'Couldn\u2019t read it.', detail: new Error('HTTP 500'), retry: () => { tried++; throw new Error('again'); } });
    const c = panelState(null), d = panelState({ state: 'nope' }), e = panelState({ state: 'empty' });
    b.querySelector('button').click();
    return a.dataset.panelState === 'loading' && !a.querySelector('button') && b.dataset.panelState === 'error' && b.title === 'Details: HTTP 500' && tried === 1 &&
      c.dataset.panelState === 'error' && d.dataset.panelState === 'error' && e.textContent === 'Nothing to show.' && [a, b, c, d, e].every(x => x.getAttribute('role') === 'status' && !/undefined|null|NaN/.test(x.textContent));
  });
})(window.PantheonTest);
