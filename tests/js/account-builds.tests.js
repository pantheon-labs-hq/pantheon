// Tests for reading equipped builds (app/js/engine/account.js). The inventory below copies the shape of the
// owner's account file (2026-11-21): Configs[].Upgrades[] are ItemIds; guns have Exilus at 8 and the arcane at 9,
// melee the stance at 8, Exilus at 9, arcane at 10, Warframes the aura at 8, Exilus at 9, arcanes at 10-11.
'use strict';

(function (T) {
  const A = window.PantheonAccount;
  const up = (id, type, lvl) => ({ ItemId: { $oid: id }, ItemType: type, UpgradeFingerprint: JSON.stringify(lvl == null ? {} : { lvl }) });
  const M = '/Lotus/Upgrades/Mods/', C = '/Lotus/Upgrades/CosmeticEnhancers/Offensive/';
  const inv = {
    Upgrades: [
      up('a1', M + 'Rifle/WeaponDamageAmountMod', 10), up('a2', M + 'Rifle/WeaponFireIterationsMod', 5),
      up('a3', M + 'Rifle/WeaponRecoilReductionMod', 3), up('a4', C + 'PrimaryDamageOnKill', 5),
      { ItemId: { $oid: 'r1' }, ItemType: M + 'Randomized/LotusRifleRandomModRare', UpgradeFingerprint: JSON.stringify({ compat: '/Lotus/Weapons/Tenno/Rifle/Rifle', lvl: 8, buffs: [{ Tag: 'WeaponCritChanceMod', Value: 536870911 }, { Tag: 'WeaponDamageAmountMod', Value: 0 }], curses: [] }) },
      up('m1', M + 'Melee/WeaponMeleeDamageMod', 10), up('m2', M + 'Stance/SwordStance', 3), up('m3', M + 'Melee/MeleeReach', 5), up('m4', C + 'GolemArcaneMeleeDamageOnCrit', 5),
      up('f1', M + 'Warframe/AvatarHealthMaxMod', 10), up('f2', M + 'Aura/EnergySiphon', 5), up('f3', M + 'Warframe/Exilus', 3),
      up('f4', '/Lotus/Upgrades/CosmeticEnhancers/Defensive/CritChanceOnDamage', 5), up('f5', C + 'GolemArcaneMeleeDamageOnCrit', 3)
    ],
    LongGuns: [{ ItemId: { $oid: 'w1' }, ItemType: '/Lotus/Weapons/Tenno/Rifle/Rifle', XP: 0,
      Configs: [{ Upgrades: ['r1', 'a1', '', 'a2', 'gone', '', '', '', 'a3', 'a4'] }, { Upgrades: [] }, { Upgrades: ['a1'] }] }],
    Melee: [{ ItemId: { $oid: 'w2' }, ItemType: '/Lotus/Weapons/Tenno/Melee/LongSword/LongSword', XP: 0,
      Configs: [{ Upgrades: ['m1', '', '', '', '', '', '', '', 'm2', 'm3', 'm4'] }] }],
    Suits: [{ ItemId: { $oid: 's1' }, ItemType: '/Lotus/Powersuits/Trinity/Trinity', XP: 0,
      Configs: [{ Upgrades: ['f1', '', '', '', '', '', '', '', 'f2', 'f3', 'f4', 'f5'] }, { Upgrades: ['f1'], AbilityOverride: { Ability: '/Lotus/Powersuits/PowersuitAbilities/HelminthShieldsBlock', Index: 2 } }] }]
  };
  const acc = A.buildAccount(inv, []);
  T('account: each unlocked Focus way is kept with its game id, its rank and whether it is a waybound made universal; the active school is read from the Focus ability', () => {
    const f = A.buildAccount({ FocusAbility: '/Lotus/Upgrades/Focus/Attack/AttackFocusAbility', FocusUpgrades: [{ ItemType: '/Lotus/Upgrades/Focus/Attack/AttackFocusAbility' },
      { ItemType: '/Lotus/Upgrades/Focus/Attack/Residual/PhysicalDamageFocusUpgrade', Level: 3 }, { ItemType: '/Lotus/Upgrades/Focus/Attack/Stats/MoreAmmoFocusUpgrade', Level: 2, IsUniversal: true }, { Level: 1 }] }, []).summary.focus;
    return f.active === 'Madurai' && f.waysUnlocked === 4 && f.ways.length === 3 && f.ways[0].level === 0 && f.ways[0].universal === false && f.ways[1].level === 3 && f.ways[2].universal === true && f.ways[2].level === 2
      // (s57) no Focus list in the read: not known (null); an empty one: nothing unlocked
      && A.buildAccount({}, []).summary.focus.ways === null && A.buildAccount({ FocusUpgrades: [] }, []).summary.focus.ways.length === 0;
  });
  T('account: what the Operator has fitted: each Tektolyst Artifact\'s configs (five mods with their ranks and one arcane), which config a school uses, the arcanes of the loadout in use (the Drifter\'s when it is the one in use), and an Amp\'s own arcanes', () => {
    const up = (id, type, lvl) => ({ ItemId: { $oid: id }, ItemType: type, UpgradeFingerprint: JSON.stringify({ lvl }) });
    const inv3 = {
      Upgrades: [up('m1', '/Lotus/Upgrades/Mods/Antiques/WeaponDamageSchools', 5), up('m2', '/Lotus/Upgrades/Mods/Antiques/CritChanceSchool', 3), up('z1', '/Lotus/Upgrades/CosmeticEnhancers/Antiques/HeatStatusProcOnUltimateKill', 5),
        up('o1', '/Lotus/Upgrades/CosmeticEnhancers/Operator/HealOnVoidMode', 5), up('o2', '/Lotus/Upgrades/CosmeticEnhancers/Operator/PullOnTransferenceIn', 4), up('v1', '/Lotus/Upgrades/CosmeticEnhancers/OperatorAmps/CritDamage', 3)],
      Antiques: [{ ItemType: '/Lotus/Weapons/Operator/Antiques/MaduraiBow/MaduraiBowAntique', Configs: [{ Upgrades: ['m1', '', 'm2', 'gone', 'z1'] }, {}, { Upgrades: ['m2'] }] },
        { ItemType: '/Lotus/Weapons/Operator/Antiques/UnairuHammer/UniaruHammerAntique', Configs: [{}, {}, {}] }],
      FocusLoadouts: [{ FocusAbility: '/Lotus/Upgrades/Focus/Attack/AttackFocusAbility', Preset: { mod: 2 } }, { FocusAbility: '/Lotus/Upgrades/Focus/Ward/WardFocusAbility', Preset: {} }],
      UseAdultOperatorLoadout: true, OperatorLoadOuts: [{ Upgrades: ['o2'] }], AdultOperatorLoadOuts: [{ Upgrades: [] }, { Upgrades: ['o1', 'o2'] }],
      LoadOutPresets: { OPERATOR_ADULT: [{ s: { ItemId: { $oid: 'suit' }, mod: 0, cus: 1 }, l: { ItemId: { $oid: 'amp1' }, mod: 0, cus: 0 } }] },
      OperatorAmps: [{ ItemId: { $oid: 'amp1' }, ItemType: '/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Barrel/X', XP: 0, Configs: [{ Upgrades: ['v1'] }] }]
    };
    const acc3 = A.buildAccount(inv3, []), g = acc3.summary.operator, bow = g.artifacts[0], amp = acc3.arsenal.find(x => x.source === 'OperatorAmps');
    const child = A.buildAccount(Object.assign({}, inv3, { UseAdultOperatorLoadout: false, LoadOutPresets: { OPERATOR: [{ s: { cus: 0 } }] } }), []).summary.operator;
    return g.artifacts.length === 2 && bow.school === 'Madurai' && bow.configs.length === 2 && bow.configs[0].config === 0 && bow.configs[0].mods.length === 2 && bow.configs[0].mods[1].rank === 3
      && bow.configs[0].arcane.type.endsWith('HeatStatusProcOnUltimateKill') && bow.configs[1].config === 2 && bow.configs[1].arcane === null && g.artifacts[1].school === 'Unairu' && g.artifacts[1].configs.length === 0
      && g.artifactConfig.Madurai === 2 && g.artifactConfig.Unairu === 0 && g.drifter === true && g.arcanes.length === 2 && g.arcanes[0].type.endsWith('HealOnVoidMode') && g.amp === 'amp1'
      && amp.builds.length === 1 && amp.builds[0].arcanes.length === 1 && amp.builds[0].arcanes[0].rank === 3 && child.drifter === false && child.arcanes.length === 1
      && A.buildAccount({}, []).summary.operator.artifacts.length === 0;
  });
  T('account: Invigoration offers carry their week, and are called old once the game week has moved on', () => {
    // Week 666 began Monday 16 November 2026 00:00 UTC; week 667 on the 23rd.
    const W666 = Date.UTC(2026, 10, 16), W667 = Date.UTC(2026, 10, 23), HOUR = 3600000;
    const h = A.buildAccount({ InfestedFoundry: { InvigorationIndex: 666, InvigorationSuitOfferings: ['/Lotus/Powersuits/Nezha/NezhaBaseSuit', '/Lotus/Powersuits/Bard/BardBaseSuit'], InvigorationsApplied: 5 } }, []).summary.helminth;
    const same = A.invigorationState(h, W667 - 1), next = A.invigorationState(h, W667 + HOUR), later = A.invigorationState(h, W667 + 8 * 24 * HOUR);
    const noWeek = A.invigorationState(A.buildAccount({ InfestedFoundry: { InvigorationSuitOfferings: ['/Lotus/Powersuits/Nezha/NezhaBaseSuit'] } }, []).summary.helminth, W667);
    return A.gameWeek(W666) === 666 && A.gameWeek(W667 - 1) === 666 && A.gameWeek(W667) === 667 && h.invigorationWeek === 666 && h.invigorationOffers.length === 2 &&
      same.state === 'current' && same.weeksOld === 0 && next.state === 'old' && next.weeksOld === 1 && later.state === 'old' && later.weeksOld === 2 &&
      noWeek.state === 'unknown' && A.invigorationState(A.buildAccount({}, []).summary.helminth, W667).state === 'none' && A.buildAccount({}, []).summary.helminth.invigorationWeek === null;
  });
  const item = type => acc.arsenal.find(a => a.type === type);

  T('equipped: empty configs are skipped, config numbers kept', () => {
    const b = item('/Lotus/Weapons/Tenno/Rifle/Rifle').builds;
    return b.length === 2 && b[0].config === 0 && b[1].config === 2;
  });
  T('equipped gun: 8 mod slots in game order with ranks, Exilus at 8, arcane at 9', () => {
    const c = item('/Lotus/Weapons/Tenno/Rifle/Rifle').builds[0];
    // File positions 1, 2, 3 are the game's slots 7, 6, 5 (the file lists the slots from the bottom right).
    return c.mods.length === 8 && c.mods[6].type.endsWith('WeaponDamageAmountMod') && c.mods[6].rank === 10 && c.mods[5] === null &&
      c.mods[4].rank === 5 && c.exilus.type.endsWith('WeaponRecoilReductionMod') && c.arcanes.length === 1 && c.arcanes[0].rank === 5;
  });
  T('equipped gun: a riven slot points at the riven, which keeps its exact rolls', () => {
    const c = item('/Lotus/Weapons/Tenno/Rifle/Rifle').builds[0];
    const r = acc.rivens.find(x => x.id === c.mods[7].riven);
    return c.mods[7].riven === 'r1' && r && r.rank === 8 && Math.abs(r.buffs[0].u - 0.5) < 1e-6 && r.compat === '/Lotus/Weapons/Tenno/Rifle/Rifle';
  });
  T('equipped: a reference to a mod no longer owned is counted, not guessed', () => item('/Lotus/Weapons/Tenno/Rifle/Rifle').builds[0].missing === 1);
  T('equipped melee: stance at 8, Exilus at 9, arcane at 10', () => {
    const c = item('/Lotus/Weapons/Tenno/Melee/LongSword/LongSword').builds[0];
    return c.stance.type.endsWith('SwordStance') && c.exilus.type.endsWith('MeleeReach') && c.arcanes.length === 1 && c.mods[7].rank === 10;
  });
  T('equipped Warframe: aura at 8, Exilus at 9, two arcanes; a config\'s Helminth ability and its slot', () => {
    const c = item('/Lotus/Powersuits/Trinity/Trinity').builds[0];
    const h = item('/Lotus/Powersuits/Trinity/Trinity').builds[1].helminth;
    // The second config carries a Helminth ability in slot 3 (Index 2); the first has none.
    return c.aura.type.endsWith('EnergySiphon') && c.exilus.type.endsWith('Exilus') && c.arcanes.length === 2 && c.arcanes[1].rank === 3 &&
      !c.helminth && h && h.slot === 3 && h.ability === 'HelminthShieldsBlock';
  });
  // Regression for workshop R127: the owner's Acceltra config A. The game shows row 1 Serration, Galvanized Chamber,
  // Vital Sense, Malignant Force and row 2 High Voltage, Galvanized Aptitude, Critical Delay, Rime Rounds, and its
  // arsenal lists Corrosive (Toxin slot 4 + Electricity slot 5) and Cold (slot 8). The file lists the slots reversed.
  T('R127: equipped slots come out in the game order, and the elements combine as in game', () => {
    const P = '/Lotus/Upgrades/Mods/Rifle/';
    const names = ['RimeRounds', 'CriticalDelay', 'GalvanizedAptitude', 'HighVoltage', 'MalignantForce', 'VitalSense', 'GalvanizedChamber', 'Serration'];
    const inv2 = { Upgrades: names.map((n, i) => up('x' + i, P + n, 3)),
      LongGuns: [{ ItemId: { $oid: 'acc' }, ItemType: '/Lotus/Weapons/Tenno/LongGuns/Acceltra', XP: 0, Configs: [{ Upgrades: names.map((n, i) => 'x' + i) }] }] };
    const cfg = A.buildAccount(inv2, []).arsenal[0].builds[0];
    const order = cfg.mods.map(m => m.type.split('/').pop());
    const want = ['Serration', 'GalvanizedChamber', 'VitalSense', 'MalignantForce', 'HighVoltage', 'GalvanizedAptitude', 'CriticalDelay', 'RimeRounds'];
    if (order.join() !== want.join()) return false;
    const W = window.PantheonWeapon;
    const text = { MalignantForce: '+60% <DT_POISON_COLOR>Toxin', HighVoltage: '+60% <DT_ELECTRICITY_COLOR>Electricity', RimeRounds: '+60% <DT_FREEZE_COLOR>Cold' };
    const weapon = { name: 'Test', damagePerShot: [10, 0, 0], totalDamage: 10, productCategory: 'LongGuns', fireRate: 1 };
    const r = W.computeWeapon({ weapon, mods: order.map(n => text[n] ? { mod: { name: n, levelStats: [{ stats: [text[n]] }] }, rank: 0 } : null) });
    return r.perType.Corrosive > 0 && r.perType.Cold > 0 && !r.perType.Magnetic && !r.perType.Toxin;
  });

  // R145: saved presets; R147: Nightwave names, acts done and progress.
  T('account: saved Warframe presets are read with their item per slot, empty slots left out (R145)', () => {
    const p = window.PantheonAccount.presets({ LoadOutPresets: { NORMAL: [
      { ItemId: { $oid: 'AAA1' }, n: '14. NOVA', s: { ItemId: { $oid: 'F1' }, mod: 0 }, l: { ItemId: { $oid: 'B1' } }, p: { ItemId: { $oid: '000000000000000000000000' } }, m: { ItemId: { $oid: 'M1' } } },
      { ItemId: { $oid: 'AAA2' }, s: { ItemId: { $oid: 'F2' } } }] } });
    return p.length === 1 && p[0].id === 'aaa1' && p[0].name === '14. NOVA' && p[0].items.frame === 'f1' && p[0].items.primary === 'b1' && p[0].items.melee === 'm1' &&
      !('secondary' in p[0].items) && window.PantheonAccount.presets({}).length === 0;
  });
  T('account: every Archon shard buff is read under the name the engines know (all 27 of the game\'s ids, plain and tauforged)', () => {
    const A2 = window.PantheonAccount, P = '/Lotus/Upgrades/Invigorations/ArchonCrystalUpgrades/ArchonCrystalUpgrade';
    const got = A2.shards({ ArchonCrystalUpgrades: [{ Color: 'ACC_BLUE', UpgradeType: P + 'WarframeRegen' }, { Color: 'ACC_BLUE_MYTHIC', UpgradeType: P + 'WarframeArmourMaxMythic' }, { Color: 'ACC_RED', UpgradeType: P + 'MeleeCritDamage' },
      { Color: 'ACC_RED_MYTHIC', UpgradeType: P + 'SecondaryCritChanceMythic' }, { Color: 'ACC_ORANGE', UpgradeType: P + 'WarframeBlastProc' }, { Color: 'ACC_PURPLE', UpgradeType: P + 'Equilibrium' }, { Color: 'ACC_GREEN', UpgradeType: P + 'WarframeToxinHeal' },
      { Color: 'ACC_YELLOW', UpgradeType: P + 'WarframeStartingEnergy' }, { Color: 'ACC_PURPLE', UpgradeType: P + 'WarframeSomethingNew' }, { UpgradeType: P + 'WarframeHealthMax' }] });
    const names = got.map(s => s.colour + ':' + s.stat + (s.tauforged ? ':T' : '')).join('|');
    return names === 'Azure:Health Regen|Azure:Armor Max:T|Crimson:Melee Critical Damage|Crimson:Secondary Critical Chance:T|Topaz:Shields on Blast kills|Violet:Energy from Health pickups|Emerald:Health on Toxin damage|Amber:Energy on Spawn|Violet:Something New' &&
      Object.keys(A2.SHARD_BUFFS).length === 27 && A2.shardBuffName('Weapon Crit Boost From Heat') === 'Secondary Critical Chance on Heat kills' && A2.shardBuffName(P + 'WarframeElectricDamageBoostMythic') === 'Ability Damage on Electricity' &&
      Object.values(A2.SHARD_BUFFS).every(n => /^[A-Za-z][A-Za-z ]{0,39}$/.test(n));
  });
  T('account: a companion config is ten slots read in reverse, as in the game; the K-Drive slot takes only a board, not the Atomicycle', () => {
    const A2 = window.PantheonAccount, oid = n => ({ $oid: String(n).padStart(24, '0') });
    const ups = Array.from({ length: 10 }, (_, i) => ({ ItemId: oid('a' + i), ItemType: '/Lotus/Upgrades/Mods/Test/M' + i, UpgradeFingerprint: '{"lvl":1}' }));
    const inv = { Suits: [{ ItemType: '/Lotus/Powersuits/Test/F', ItemId: oid(1), XP: 0 }], MiscItems: [{ ItemType: '/R/X', ItemCount: 1 }], XPInfo: [{ ItemType: '/x', XP: 1 }], Created: { $date: { $numberLong: '1' } },
      KubrowPets: [{ ItemType: '/Lotus/Types/Game/KubrowPet/TestPet', ItemId: oid(2), XP: 0, Configs: [{ Upgrades: ups.map(u => u.ItemId.$oid) }] }], Upgrades: ups,
      Motorcycles: [{ ItemType: '/Lotus/Types/Vehicles/Motorcycle/MotorcyclePowerSuit', ItemId: oid(3) }],
      LoadOutPresets: { KDRIVE: [{ p: { ItemId: oid(3), mod: 0 }, ItemId: oid(9) }] } };
    const a = A2.buildAccount(inv, []), pet = a.arsenal.find(x => x.source === 'KubrowPets'), mods = pet.builds[0].mods.map(m => m && m.type.split('M').pop());
    const bike = a.arsenal.find(x => x.source === 'Motorcycles');
    const withBoard = A2.vehicles({ Hoverboards: [{ ItemId: oid(3) }], LoadOutPresets: inv.LoadOutPresets });
    return mods.join('') === '9876543210' && !pet.builds[0].extra && bike.group === 'Atomicycle' && !A2.vehicles(inv).items.kdrive && withBoard.items.kdrive === String(3).padStart(24, '0');
  });
  T('account: each shard keeps its slot; an empty slot is an empty entry in the file (seen: [[], [], {Color}])', () => {
    const got = window.PantheonAccount.shards({ ArchonCrystalUpgrades: [[], [], { Color: 'ACC_YELLOW_MYTHIC', UpgradeType: '/Lotus/Upgrades/Invigorations/ArchonCrystalUpgrades/ArchonCrystalUpgradeWarframeCastingSpeedMythic' }, {}, { Color: 'ACC_RED' }] });
    return got.length === 2 && got[0].slot === 2 && got[0].colour === 'Amber' && got[0].tauforged && got[1].slot === 4 && got[1].colour === 'Crimson';
  });
  T('account: a loadout\'s second and third exalted item are read; a Peculiar mod in a config is a mod, not an arcane', () => {
    const A2 = window.PantheonAccount;
    const p = A2.presets({ LoadOutPresets: { NORMAL: [{ ItemId: { $oid: 'AAA1' }, n: 'Khora', s: { ItemId: { $oid: 'F1' }, mod: 0 }, a: { ItemId: { $oid: 'E1' }, mod: 0 }, b: { ItemId: { $oid: 'E2' }, mod: 1 }, c: { ItemId: { $oid: 'E3' }, mod: 2 } }] } });
    const acc = A2.buildAccount({ Upgrades: [{ ItemId: { $oid: 'u1' }, ItemType: '/Lotus/Upgrades/CosmeticEnhancers/Peculiars/FlowerPowerMod', UpgradeFingerprint: '{"lvl":0}' }, { ItemId: { $oid: 'u2' }, ItemType: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill', UpgradeFingerprint: '{"lvl":5}' }],
      LongGuns: [{ ItemId: { $oid: 'w1' }, ItemType: '/Lotus/Weapons/Tenno/Rifle/Rifle', XP: 1, Configs: [{ Upgrades: ['u1', '', '', '', '', '', '', '', '', 'u2'] }] }] }, []);
    const cfg = acc.arsenal[0].builds[0], kindOf = t => (acc.mods.find(m => m.type === t) || {}).kind;
    return p[0].items.exalted === 'e1' && p[0].items.exalted2 === 'e2' && p[0].items.exalted3 === 'e3' && p[0].configs.exalted3 === 2 &&
      cfg.arcanes.length === 1 && /PrimaryDamageOnKill$/.test(cfg.arcanes[0].type) && cfg.mods.filter(Boolean).length === 1 && /FlowerPowerMod$/.test(cfg.mods.filter(Boolean)[0].type) &&
      kindOf('/Lotus/Upgrades/CosmeticEnhancers/Peculiars/FlowerPowerMod') === 'Mod' && kindOf('/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill') === 'Arcane';
  });
  T('account: a loadout says which config of each item it uses and which loadout is on; the loadouts holding a weapon, best first', () => {
    const A2 = window.PantheonAccount, z = '000000000000000000000000';
    const p = A2.presets({ CurrentLoadOutIds: [{ $oid: 'AAA2' }, { $oid: 'S1' }], LoadOutPresets: { NORMAL: [
      { ItemId: { $oid: 'AAA1' }, n: 'One', s: { ItemId: { $oid: 'F1' }, mod: 2 }, l: { ItemId: { $oid: 'B1' }, mod: 0 }, m: { ItemId: { $oid: 'M1' } } },
      { ItemId: { $oid: 'AAA2' }, n: 'Two', s: { ItemId: { $oid: 'F2' }, mod: 0 }, l: { ItemId: { $oid: 'B1' }, mod: 1 } },
      { ItemId: { $oid: 'AAA3' }, n: 'Three', s: { ItemId: { $oid: 'F3' }, mod: 1 }, l: { ItemId: { $oid: 'B1' }, mod: 2 } },
      { ItemId: { $oid: 'AAA4' }, n: 'No frame', s: { ItemId: { $oid: z } }, l: { ItemId: { $oid: 'B1' }, mod: 2 } }] } });
    const names = (id, cfg) => A2.loadoutsWith(p, id, cfg).map(x => x.preset.name).join();
    const first = A2.loadoutsWith(p, 'B1', 2)[0];
    return p[0].configs.frame === 2 && p[0].configs.primary === 0 && !('melee' in p[0].configs) && !p[0].active && p[1].active &&
      names('B1', 2) === 'Three,Two,One' && names('b1', null) === 'Two,One,Three' && names('B1', 0) === 'One,Two,Three' && names('M1', 0) === 'One' && names('F1', 0) === '' && names('', 0) === '' &&
      first.frameId === 'f3' && first.frameConfig === 1 && first.itemConfig === 2 && first.slot === 'primary' && A2.loadoutsWith(p, 'M1', null)[0].itemConfig === null;
  });
  // (2026-12-20) A loadout slot's appearance config (`cus`) is its own, apart from its mod config (`mod`). Made-up presets.
  T('account: a loadout says which appearance config (cus) each item wears, apart from its mod config, for the Warframe, its companion and Archwing, the Necramech and a K-Drive; a bad or missing cus is left out', () => {
    const A2 = window.PantheonAccount, z = '000000000000000000000000';
    const lp = { NORMAL: [{ ItemId: { $oid: 'AAA1' }, n: 'One', s: { ItemId: { $oid: 'F1' }, mod: 2, cus: 0 }, l: { ItemId: { $oid: 'B1' }, mod: 1, cus: 2 }, p: { ItemId: { $oid: 'P1' }, mod: 0 },
        m: { ItemId: { $oid: 'M1' }, cus: -1 }, h: { ItemId: { $oid: 'H1' }, cus: 1.5 }, a: { ItemId: { $oid: z }, cus: 1 } }],
      SENTINEL: [{ ItemId: { $oid: 'AAA1' }, s: { ItemId: { $oid: 'C1' }, mod: 0, cus: 1 }, l: { ItemId: { $oid: 'CW1' }, cus: 2 } }],
      ARCHWING: [{ ItemId: { $oid: 'AAA1' }, s: { ItemId: { $oid: 'W1' }, cus: 3 } }],
      MECH: [{ s: { ItemId: { $oid: 'N1' }, mod: 1, cus: 2 } }], KDRIVE: [{ p: { ItemId: { $oid: 'K1' }, cus: 1 } }] };
    const p = A2.presets({ LoadOutPresets: lp })[0], v = A2.vehicles({ Hoverboards: [{ ItemId: { $oid: 'K1' } }], LoadOutPresets: lp });
    return p.looks.frame === 0 && p.configs.frame === 2 && p.looks.primary === 2 && p.configs.primary === 1 && !('secondary' in p.looks) && p.configs.secondary === 0 &&
      !('melee' in p.looks) && !('archgun' in p.looks) && !('exalted' in p.looks) && p.more.looks.companion === 1 && p.more.looks.companionWeapon === 2 && p.more.looks.archwing === 3 &&
      v.looks.necramech === 2 && v.configs.necramech === 1 && v.looks.kdrive === 1 && v.looks.archwing === 3 && !('kdrive' in A2.vehicles({ LoadOutPresets: lp }).looks);
  });
  T('account: Nightwave standing is named by its season; unknown syndicates are cleaned up, never shown raw (R147)', () => {
    const A2 = window.PantheonAccount, d = r => A2.describeChanges({ changes: r }, [])[0].label;
    return A2.nightwaveSeason('RadioLegionIntermission16Syndicate') === 'Intermission 16' && A2.nightwaveSeason('RadioLegionIntermissionSyndicate') === 'Intermission 1' &&
      A2.nightwaveSeason('RadioLegion3Syndicate') === 'Season 3' && A2.nightwaveSeason('RadioLegionSyndicate') === 'Season 1' && A2.nightwaveSeason('RedVeilSyndicate') === null &&
      d({ 'standing|RadioLegionIntermission16Syndicate': [0, 4500] }) === 'Nightwave standing (Intermission 16)' && d({ 'standing|RedVeilSyndicate': [0, 1] }) === 'Red Veil standing' &&
      d({ 'standing|SomeNewSyndicate': [0, 1] }) === 'Some New standing' && A2.syndicateName('RadioLegion2Syndicate') === 'Nightwave (Season 2)';
  });
  T('account: the Boosters list is read with its end in ms (the game gives seconds; a $date or ms is read too); entries that are not boosters are dropped (s57)', () => {
    const b = A.buildAccount({ Boosters: [{ ItemType: '/Lotus/Types/Boosters/AffinityBooster', ExpiryDate: 1800000000 }, { ItemType: '/Lotus/Types/Boosters/DamageBlessing', ExpiryDate: { $date: { $numberLong: '1800000000000' } } },
      { ItemType: '/Lotus/Types/Boosters/CreditBooster', ExpiryDate: 1800000000000 }, { ExpiryDate: 5 }, { ItemType: '/Lotus/Types/Boosters/HealthBlessing' }] }, []).boosters;
    return b.length === 4 && b[0].type === '/Lotus/Types/Boosters/AffinityBooster' && b[0].to === 1800000000000 && b[1].to === 1800000000000 && b[2].to === 1800000000000 && b[3].to === 0 &&
      A.buildAccount({}, []).boosters.length === 0;
  });
  T('account: Nightwave acts done and progress are read;an act is named from DE\'s export, else from its short name (R147)', () => {
    const A2 = window.PantheonAccount;
    const nw = A2.nightwave({ SeasonChallengeHistory: [{ challenge: 'SeasonDailyCodexScan', id: '00190008000000000000010A' }, { challenge: '' }],
      ChallengeProgress: [{ Name: 'SeasonWeeklyPermanentKillEximus16', Progress: 12 }, { Name: 'BladeMastery1', Progress: 5 }],
      Affiliations: [{ Tag: 'RadioLegionIntermission16Syndicate', Standing: 4500, Title: 3 }, { Tag: 'RedVeilSyndicate', Standing: 1 }] });
    const cat = [{ id: '/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyPermanentKillEximus16', name: 'Eximus Eliminator', category: 'Nightwave act', entry: {} }];
    const names = A2.buildNames(cat);
    const line = A2.describeChanges({ changes: { 'nwact|SeasonWeeklyPermanentKillEximus16#0019': [null, 1] } }, cat)[0];
    return nw.history.length === 1 && nw.history[0].id === '00190008000000000000010a' && nw.progress.SeasonWeeklyPermanentKillEximus16 === 12 && !('BladeMastery1' in nw.progress) &&
      nw.standing.length === 1 && nw.standing[0].season === 'Intermission 16' && nw.standing[0].rank === 3 &&
      A2.actName('SeasonWeeklyPermanentKillEximus16', names) === 'Eximus Eliminator' && A2.actName('SeasonDailyCodexScan', names) === 'Codex Scan' &&
      A2.actName('SeasonWeeklyHardCompleteSortie', null) === 'Complete Sortie' && line.label === 'Nightwave act done: Eximus Eliminator' && line.kind === 'nwact';
  });
  T('account (s59): every challenge\'s count so far is kept by its short name (Fornax node, Nightwave and other), for Heimdall', () => {
    const c = window.PantheonAccount.buildAccount({ ChallengeProgress: [{ Name: 'CasinoNodeBChallenge', Progress: 350 }, { Name: 'SeasonWeeklyHardHighGround', Progress: 4 },
      { Name: 'BladeMastery1', Progress: '5' }, { Progress: 3 }, null] }, []).challenges;
    return Object.keys(c).length === 3 && c.CasinoNodeBChallenge === 350 && c.SeasonWeeklyHardHighGround === 4 && c.BladeMastery1 === 5 &&
      Object.keys(window.PantheonAccount.buildAccount({}, []).challenges).length === 0;
  });
  T('account: a modular weapon goes by its main part (a Kitgun by its chamber, a Zaw by its strike, an Amp by its prism) and lists its parts; other items have none (s48)', () => {
    const A2 = window.PantheonAccount;
    const cat = [['/L/Kit/Barrel/Catch', 'Catchmoon'], ['/L/Kit/Handle/Haymaker', 'Haymaker'], ['/L/Kit/Clip/Splat', 'Splat'], ['/L/Zaw/Tip/TipOne', 'Balla'], ['/L/Zaw/Handle/H1', 'Peye'],
      ['/L/Amp/Set1/Barrel/A', 'Raplak Prism'], ['/L/Braton', 'Braton']].map(([id, name]) => ({ id, name, category: 'Weapon', entry: {} }));
    const acc = A2.buildAccount({
      Pistols: [{ ItemType: '/Lotus/Weapons/SolarisUnited/Secondary/LotusModularSecondary', XP: 900000, ModularParts: ['/L/Kit/Handle/Haymaker', '/L/Kit/Barrel/Catch', '/L/Kit/Clip/Splat'] }],
      Melee: [{ ItemType: '/Lotus/Weapons/Ostron/Melee/LotusModularWeapon', XP: 0, ItemName: 'Stabby', ModularParts: ['/L/Zaw/Handle/H1', '/L/Zaw/Tip/TipOne', '/L/Zaw/Unknown/X'] }],
      OperatorAmps: [{ ItemType: '/Lotus/Weapons/Sentients/OperatorAmplifiers/OperatorAmpWeapon', XP: 0, ModularParts: ['/L/Amp/Set1/Barrel/A'] }, { ItemType: '/Lotus/Weapons/Sentients/OperatorAmplifiers/OperatorAmpWeapon', XP: 0, ModularParts: ['/L/Nothing/Known'] }],
      LongGuns: [{ ItemType: '/L/Braton', XP: 0 }] }, cat).arsenal;
    const by = n => acc.find(a => a.name === n);
    return !!by('Catchmoon') && by('Catchmoon').parts.join() === 'Catchmoon,Haymaker,Splat' && by('Balla').customName === 'Stabby' && by('Balla').parts.join() === 'Balla,Peye' &&
      !!by('Raplak Prism') && !!by('Amp') && by('Amp').parts.length === 0 && by('Braton').parts.length === 0;
  });
  T('account: a damaged inventory still reads: empty entries in its lists are dropped, a config keeps its place, and what is whole is kept (s48)', () => {
    const A2 = window.PantheonAccount;
    const acc = A2.buildAccount({ PlayerLevel: 7, Suits: [null, { ItemType: '/L/Frame', XP: 900000, Configs: [null, { Upgrades: [null, 5, 'zz'] }] }, {}], LongGuns: [{ ItemType: '/L/Braton', XP: 0 }, null],
      Upgrades: [null, { ItemType: '/L/Mod', UpgradeFingerprint: '{bad json' }, { ItemId: { $oid: 'q' } }], RawUpgrades: [{ ItemType: '/L/Mod2', ItemCount: 2 }, null], MiscItems: [null, { ItemType: null }],
      XPInfo: [null, {}], QuestKeys: [null, { ItemType: '/L/Quest', Completed: true }], PendingRecipes: [{}, null], Affiliations: [null], EvolutionProgress: [null],
      InfestedFoundry: { Resources: [null], InvigorationSuitOfferings: [null, '/L/Powersuits/Rhino/RhinoBaseSuit'] } }, []);
    return acc.summary.mr === 7 && acc.arsenal.filter(a => a.type === '/L/Frame').length === 1 && acc.arsenal.some(a => a.type === '/L/Braton') && acc.summary.questsDone === 1 &&
      acc.mods.some(m => m.type === '/L/Mod2') && acc.summary.helminth.invigorationOffers.length === 1 &&
      // A list read by place keeps its places: the loadout in use is the second id here, not moved up to the first.
      (ps => ps.length === 1 && !ps[0].active)(A2.buildAccount({ CurrentLoadOutIds: [null, { $oid: 'aaaaaaaaaaaaaaaaaaaaaaaa' }], LoadOutPresets: { NORMAL: [null, { ItemId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, n: 'One' }] } }, []).presets) && Array.isArray(A2.buildAccount(null, []).arsenal) && A2.buildAccount([], []).arsenal.length === 0;
  });
  T('account: bookkeeping keys never show as raw numbers; XP is named by item; unnamed items are spaced (s38)', () => {
    const A2 = window.PantheonAccount;
    const ch = { 'nwact-v2': [null, 1], 'invig|/Lotus/Powersuits/Saryn/Saryn': [1700000000000, 1700604800000], 'invig|/Lotus/Powersuits/Gara/Gara': [1700604800000, 1700000000000],
      'xp|64ab12': [1000, 4000], 'xp|ffff00': [10, 20], 'MiscItems|/Lotus/Types/Items/MiscItems/PolymerBundle': [10, 40] };
    const l = A2.describeChanges({ changes: ch }, [], 0, { itemName: id => id === '64ab12' ? 'Braton' : null });
    const by = k => l.find(x => x.key === k);
    return l.length === 4 && !by('nwact-v2') && by('invig|/Lotus/Powersuits/Saryn/Saryn').label === 'Invigorated: Saryn' && by('invig|/Lotus/Powersuits/Saryn/Saryn').change === 1 &&
      !by('invig|/Lotus/Powersuits/Gara/Gara') && by('xp|64ab12').label === 'XP on Braton' && by('xp|ffff00').label === 'XP on an item' &&
      by('MiscItems|/Lotus/Types/Items/MiscItems/PolymerBundle').label === 'Polymer Bundle';
  });
  T('account: a Nightwave act is done in a window only when its progress crosses the export\'s target (session 15.5)', () => {
    const A2 = window.PantheonAccount;
    const cat = [{ id: '/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyPermanentKillEximus16', name: 'Eximus Eliminator', category: 'Nightwave act', entry: { required: 30 } }];
    const d = ch => A2.describeChanges({ changes: ch }, cat).filter(l => l.kind === 'nwact');
    const k = 'nwact|SeasonWeeklyPermanentKillEximus16#0019';
    return d({ [k]: [null, 12] }).length === 0 && d({ [k]: [12, 29] }).length === 0 && d({ [k]: [30, 30] }).length === 0 &&
      d({ [k]: [12, 30] }).length === 1 && d({ [k]: [12, 30] })[0].change === 1 && d({ 'nwact|SeasonWeeklyBeastSlayer#0019': [null, 1] }).length === 1;
  });
  T('game data: DE\'s Nightwave export becomes act rows; a file without acts adds nothing (R147)', () => {
    const G = window.PantheonGameData;
    const rows = G.buildCatalogue({ ExportNightwave: { ExportNightwave: { affiliationTag: 'RadioLegionIntermission16Syndicate',
      challenges: [{ uniqueName: '/Lotus/Types/Challenges/Seasons/Daily/SeasonDailyCodexScan', name: 'Researcher', description: 'Scan 8 enemies', standing: 1000, required: 8 }],
      rewards: [{ uniqueName: '/Lotus/StoreItems/Types/Items/MiscItems/Forma', itemCount: 1 }] } } });
    return rows.length === 1 && rows[0].category === 'Nightwave act' && rows[0].name === 'Researcher' && rows[0].entry.required === 8 &&
      rows[0].entry.season === 'RadioLegionIntermission16Syndicate' && G.buildCatalogue({ ExportNightwave: {} }).length === 0;
  });
  T('game data: cosmetics are named from ExportFlavour, Endo stacks by their Endo value (s58, plan 39 A)', () => {
    const G = window.PantheonGameData;
    const rows = G.buildCatalogue({
      ExportFlavour: { ExportFlavour: [{ uniqueName: '/Lotus/Interface/Graphics/CustomUI/Backgrounds/MadeUpBackground', name: 'Made-Up Background', description: 'A custom UI background.', codexSecret: false }] },
      ExportFusionBundles: { ExportFusionBundles: [
        { uniqueName: '/Lotus/Upgrades/Mods/FusionBundles/MadeUpFusionBundle', description: 'Consumed in the fusion process.', codexSecret: false, fusionPoints: 1500 },
        { uniqueName: '/Lotus/Upgrades/Mods/FusionBundles/MadeUpEmptyBundle', description: '', codexSecret: false }] } });
    const by = id => rows.find(r => r.id.endsWith(id));
    return rows.length === 3 && by('MadeUpBackground').category === 'Cosmetic' && by('MadeUpBackground').name === 'Made-Up Background' &&
      by('MadeUpFusionBundle').name === '1,500 Endo' && by('MadeUpFusionBundle').category === 'Endo' && by('MadeUpFusionBundle').entry.fusionPoints === 1500 &&
      // (2026-12-18, labels) a thing DE leaves unnamed is shown as words, never its code (was 'MadeUpEmptyBundle')
      by('MadeUpEmptyBundle').name === 'Made Up Empty Bundle';
  });

  T('game data: things accounts hold that DE lists nowhere get a name: the 25 Peely Pix, the Legendary Core, old precepts; a Helminth ability recipe is named after its ability', () => {
    const G = window.PantheonGameData, rows = G.buildCatalogue({ ExportUpgrades: { ExportUpgrades: [{ uniqueName: '/Lotus/Upgrades/Mods/Fusers/LegendaryModFuser', name: 'Legendary Core (DE)' }] } });
    const by = id => rows.find(r => r.id === id) || {};
    const pix = rows.filter(r => r.category === 'Peely Pix');
    const inv = { Recipes: [{ ItemType: '/Lotus/Types/Recipes/AbilityOverrides/AshShurikenBlueprint', ItemCount: 1 }, { ItemType: '/Lotus/Types/Recipes/AbilityOverrides/NoSuchBlueprint', ItemCount: 1 }] };
    const cat = [{ id: '/Lotus/Powersuits/Ash/Ash', name: 'Ash', category: 'Warframe', entry: { abilities: [{ abilityUniqueName: '/Lotus/Powersuits/Ninja/Abilities/GlaiveAbility', abilityName: 'Shuriken' }] } }];
    const bps = A.buildAccount(inv, cat).blueprints;
    return pix.length === 25 && by('/Lotus/Upgrades/Stickers/AllowNecramechSummonSticker').name === 'Vintage Tech' && by('/Lotus/Upgrades/Stickers/StickerEnemyRifle').name === 'Through My Heart'
      && by('/Lotus/Upgrades/Mods/Fusers/LegendaryModFuser').name === 'Legendary Core (DE)' && by('/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick').name === 'Striker'
      && G.groupOf(by('/Lotus/Types/Keys/TestKeyErisBoss')) === 'quests'
      && bps.find(b => /AshShuriken/.test(b.type)).name === 'Shuriken (Helminth ability)' && bps.find(b => /NoSuch/.test(b.type)).name === 'NoSuchBlueprint';
  });

  // Session s31: the Railjack's reactors. Shape as in the owner's inventory (2026-11-25, looked at read-only): repaired
  // parts in CrewShipWeaponSkins with a riven-like fingerprint string, the fitted ones by id in CrewShips[0].Configs[0].Skins.
  T('account: the Railjack\'s fitted reactor and its rolls (Zekti = Zetki, C = Mk III; Value / 0x3FFFFFFF)', () => {
    const skin = (id, type, buffs, sub) => ({ ItemId: { $oid: id }, ItemType: '/Lotus/Upgrades/Skins/RailJack/' + type,
      UpgradeFingerprint: JSON.stringify({ SubroutineIndex: sub || 0, compat: '/Lotus/Upgrades/Skins/RailJack/' + type, buffs }) });
    const MAX = 1073741823;
    const inv = {
      CrewShipWeaponSkins: [
        skin('x1', 'ReactorZektiC', [{ Tag: 'PowerStr', Value: MAX }, { Tag: 'PowerRange', Value: Math.floor(MAX / 2) }]),
        skin('x2', 'ReactorLavanB', [{ Tag: 'PowerDuration', Value: 0 }], 1),
        skin('x3', 'EnginesLavanC', [{ Tag: 'Speed', Value: MAX }])
      ],
      CrewShips: [{ ItemType: '/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness', Configs: [{ Skins: ['', 'x3', 'x1'] }] }]
    };
    const rj = A.railjack(inv), f = rj.fitted;
    const none = A.railjack({});
    return rj.hasShip && rj.reactors.length === 2 && f && f.house === 'Zetki' && f.mark === 'Mk III' && f.rolls.strength === 1 &&
      Math.abs(f.rolls.range - 0.5) < 1e-6 && f.rolls.duration === undefined && rj.reactors[1].mark === 'Mk II' && rj.reactors[1].trait === 1 &&
      !rj.reactors[1].fitted && none.fitted === null && none.hasShip === false;
  });
  // (2026-12-19, the owner: "the railjack screen not loading my configs or stats") The Plexus: CrewShipHarnesses[0],
  // its Configs[0].Upgrades the fitted mods' ids in the game's slot order (Battle 0-2, Tactical 3-5, then Integrated
  // with the aura among them), as the helper keeps it. Made-up ids and ranks.
  T('account: the Railjack\'s Plexus is read from the account and placed in its slots, and its Integrated lines reach the ship\'s numbers', () => {
    const P = window.PantheonPlexus, R = window.PantheonRailship, RJ = '/Lotus/Upgrades/Mods/Railjack/';
    const mod = (path, name, stats) => ({ uniqueName: RJ + path, name, baseDrain: 2, levelStats: stats.map(s => ({ stats: [s] })) });
    const mods = [mod('Abilities/MadeUpRam', 'Particle Ram', ['x', 'y']), mod('Abilities/MadeUpPulse', 'Blackout Pulse', ['x']),
      mod('Tactical/MadeUpCloak', 'Void Cloak', ['x']), mod('Piloting/MadeUpSpeed', 'Made-up Speed', ['+5% Railjack Speed', '+10% Railjack Speed']),
      mod('Engineering/MadeUpMatrix', 'Made-up Matrix', ['+1% Hull'])];
    const up = (id, path, lvl) => ({ ItemId: { $oid: id }, ItemType: RJ + path, UpgradeFingerprint: JSON.stringify({ lvl }) });
    const inv = {
      Upgrades: [up('u1', 'Abilities/MadeUpRam', 1), up('u2', 'Tactical/MadeUpCloak', 0), up('u3', 'Piloting/MadeUpSpeed', 1), up('u4', 'Engineering/MadeUpMatrix', 0)],
      // Slot 1 (Battle, Offensive) holds the Ram, slot 5 (Tactical, Super) the Cloak; the aura sits among the Integrated.
      CrewShipHarnesses: [{ ItemType: '/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness', Configs: [{ Upgrades: ['', 'u1', '', '', '', 'u2', 'u4', '', 'u3', 'gone'] }, { Upgrades: ['u3'] }] }]
    };
    const rj = A.railjack(inv), b = P.fromAccount(rj.plexus, mods);
    const plexusOk = Array.isArray(rj.plexus) && rj.plexus.length === 4 && rj.plexus[0].at === 1 && rj.plexus.find(s => s.at === 8).rank === 1 &&
      b && b.battle[1] && b.battle[1].id === RJ + 'Abilities/MadeUpRam' && b.battle[1].rank === 1 && !b.battle[0] && b.tactical[2] && b.tactical[2].id === RJ + 'Tactical/MadeUpCloak' &&
      b.aura[0] && b.aura[0].id === RJ + 'Engineering/MadeUpMatrix' && b.integrated[0] && b.integrated[0].id === RJ + 'Piloting/MadeUpSpeed' && b.integrated.filter(Boolean).length === 1;
    // The Integrated and aura lines (as the Railjack tab passes them) count in the ship: speed 150 x 1.10.
    const byId = new Map(mods.map(m => [m.uniqueName, m])), full = {};
    for (const g of P.LAYOUT) full[g.id] = b[g.id].map(s => (s ? { mod: byId.get(s.id), rank: s.rank } : null));
    const lines = P.evaluate(full).lines.filter(l => l.group === 'integrated' || l.group === 'aura').map(l => l.text);
    const s = R.ship({ table: {}, parts: {}, plexusLines: lines, guns: {} });
    return plexusOk && Math.abs(s.speed - 165) < 1e-9 && Math.abs(s.hull - 1050 * 1.01) < 1e-9 &&
      A.railjack({}).plexus === null && P.fromAccount([], mods) === null && P.fromAccount(null, mods) === null;
  });
  // ---- Helminth invigorations and secretions (s32). The shape copies the owner's file (2026-11-25): a Warframe in
  // Suits gains OffensiveUpgrade, DefensiveUpgrade and UpgradesExpiry; InfestedFoundry.Resources counts are tenths of
  // a percent (310 = 31%). Made-up values. ----
  T('account: a Warframe\'s invigoration (Revenant: +250% Secondary Damage and +75% Reload Speed, 7 days), Strength/Efficiency ones with their ability stat, an unknown path kept by name; secretions in percent', () => {
    const NOW = Date.UTC(2026, 10, 25, 7), I = '/Lotus/Upgrades/Invigorations/', DAY = 86400000;
    const acc2 = A.buildAccount({
      Suits: [
        { ItemId: { $oid: 'v1' }, ItemType: '/Lotus/Powersuits/Revenant/Revenant', XP: 0, OffensiveUpgrade: I + 'Offensive/OffensiveInvigorationSecondaryDamage', DefensiveUpgrade: I + 'Utility/UtilityInvigorationReloadSpeed', UpgradesExpiry: { $date: { $numberLong: String(NOW + 7 * DAY) } } },
        { ItemId: { $oid: 'v2' }, ItemType: '/Lotus/Powersuits/Saryn/Saryn', XP: 0, OffensiveUpgrade: I + 'Offensive/OffensiveInvigorationPowerStrength', DefensiveUpgrade: I + 'Utility/UtilityInvigorationPowerEfficiency', UpgradesExpiry: { $date: { $numberLong: String(NOW - DAY) } } },
        { ItemId: { $oid: 'v3' }, ItemType: '/Lotus/Powersuits/Mag/Mag', XP: 0, OffensiveUpgrade: I + 'Offensive/OffensiveInvigorationSomethingNew' },
        { ItemId: { $oid: 'v4' }, ItemType: '/Lotus/Powersuits/Volt/Volt', XP: 0 }],
      InfestedFoundry: { InvigorationsApplied: 6, Resources: [{ ItemType: '/Lotus/Types/Items/InfestedFoundry/HelminthBile', Count: 310 }, { ItemType: '/Lotus/Types/Items/InfestedFoundry/HelminthCalx', Count: 815 }] }
    }, []);
    const by = n => acc2.arsenal.find(a => a.type.endsWith('/' + n));
    const rev = by('Revenant').invigoration, sar = by('Saryn').invigoration, mag = by('Mag').invigoration;
    const sec = acc2.summary.helminth.secretions;
    return rev.offensive.name === '+250% Secondary Damage' && rev.offensive.stat === null && rev.utility.name === '+75% Reload Speed' && rev.expiresAt === NOW + 7 * DAY &&
      A.invigorationActive(rev, NOW) && !A.invigorationActive(sar, NOW) && sar.offensive.stat === 'strength' && sar.offensive.value === 2 && sar.utility.stat === 'efficiency' && sar.utility.value === 0.75 &&
      mag.offensive.known === false && mag.offensive.name === 'Something New' && mag.utility === null && mag.expiresAt === null && by('Volt').invigoration === null &&
      sec.find(x => x.name === 'Bile').percent === 31 && sec.find(x => x.name === 'Calx').percent === 81.5 && Object.keys(A.INVIGORATIONS).length === 20;
  });
  T('account: an infusion between imports (counter 5 -> 6, Bile 86% -> 31%, Synthetics 83% -> 45%) costs 55% Bile and 38% Synthetics and names the frame whose invigoration ends 7 days on; first-seen keys and a counter reset with nothing spent are no infusion; Helminth changes read in percent', () => {
    const T0 = Date.UTC(2026, 10, 25, 6, 49), DAY = 86400000, B = 'helminth|/Lotus/Types/Items/InfestedFoundry/Helminth';
    const arsenal = [{ name: 'Revenant', group: 'Warframes', invigoration: { offensive: { name: '+250% Secondary Damage' }, utility: { name: '+75% Reload Speed' }, expiresAt: T0 + 7 * DAY - 60000 } },
      { name: 'Volt', group: 'Warframes', invigoration: { offensive: { name: '+200% Ability Strength' }, utility: null, expiresAt: T0 - 3 * DAY } }];
    const history = [
      { at: T0, sourceTime: T0, changes: { 'helminth|InvigorationsApplied': [5, 6], [B + 'Bile']: [860, 310], [B + 'Synthetics']: [830, 450], 'MiscItems|/x': [1, 2] } },
      { at: T0 - DAY, sourceTime: T0 - DAY, changes: { 'helminth|InvigorationsApplied': [null, 5], [B + 'Calx']: [null, 815] } },
      { at: T0 - 2 * DAY, sourceTime: T0 - 2 * DAY, changes: { 'helminth|InvigorationsApplied': [10, 0], [B + 'Oxides']: [700, 900] } }];
    const inf = A.infusions(history, arsenal), d = inf[0];
    const lines = A.describeChanges(history[0], []), bile = lines.find(l => /Bile/.test(l.label)), cnt = lines.find(l => l.key === 'helminth|InvigorationsApplied');
    return inf.length === 1 && d.count === 1 && d.at === T0 && d.frames.length === 1 && d.frames[0].name === 'Revenant' &&
      d.cost.map(c => c.name + ' ' + c.percent).join() === 'Bile 55,Synthetics 38' && d.cost[0].before === 86 && d.cost[0].after === 31 &&
      bile.before === 86 && bile.after === 31 && bile.change === -55 && bile.unit === '%' && cnt.change === 1;
  });
  T('account: the Override (counter 10 -> 0 with secretions spent) is an infusion marked override; the 10th and the Override between two imports count 2 by the frames invigorated in the window, cost together', () => {
    const T0 = Date.UTC(2026, 11, 2, 9), DAY = 86400000, B = 'helminth|/Lotus/Types/Items/InfestedFoundry/Helminth';
    const inv = (name, endsAt) => ({ name, group: 'Warframes', invigoration: { offensive: { name: '+200% Ability Strength' }, utility: null, expiresAt: endsAt } });
    // One: an earlier import (T0 - 2 days), then the Override on Mesa synced at T0.
    const one = A.infusions([
      { at: T0 - 2 * DAY, sourceTime: T0 - 2 * DAY, changes: { 'MiscItems|/x': [1, 2] } },
      { at: T0, sourceTime: T0, changes: { 'helminth|InvigorationsApplied': [10, 0], [B + 'Oxides']: [900, 450], [B + 'Calx']: [600, 300] } }],
      [inv('Mesa', T0 + 7 * DAY - 600000), inv('Nova', T0 + 3 * DAY)]);
    // Two: the 10th infusion (Nova) and the Override (Mesa) both before the next import: counter 9 -> 0.
    const two = A.infusions([
      { at: T0 - DAY, sourceTime: T0 - DAY, changes: { 'MiscItems|/x': [1, 2] } },
      { at: T0, sourceTime: T0, changes: { 'helminth|InvigorationsApplied': [9, 0], [B + 'Bile']: [900, 100] } }],
      [inv('Mesa', T0 + 7 * DAY - 600000), inv('Nova', T0 + 7 * DAY - 7200000), inv('Volt', T0 + 2 * DAY)]);
    const o = one[0], w = two[0];
    return one.length === 1 && o.override && o.count === 1 && o.frames.map(f => f.name).join() === 'Mesa' && o.cost.map(c => c.name + ' ' + c.percent).join() === 'Oxides 45,Calx 30' &&
      two.length === 1 && w.override && w.count === 2 && w.frames.map(f => f.name).sort().join() === 'Mesa,Nova' && w.cost.length === 1 && w.cost[0].percent === 80;
  });
  // ---- Infusion costs per Warframe (s32): made-up infusion-log entries in the helper's shape ----
  const H = 'helminth|/Lotus/Types/Items/InfestedFoundry/Helminth', P = '/Lotus/Powersuits/';
  const ARS = [['Cowgirl/Cowgirl', 'Mesa'], ['Nova/Nova', 'Nova'], ['Glass/Glass', 'Gara'], ['Revenant/Revenant', 'Revenant']].map(([t, n]) => ({ type: P + t, name: n, group: 'Warframes' }));
  // One import: counter before -> after, secretions spent { name: [before %, after %] }, frames infused { type: days since W0 }.
  const W0 = Date.UTC(2026, 10, 2, 12), DAY = 86400000;
  const entry = (day, counter, spent, infused) => {
    const at = W0 + day * DAY, changes = { 'helminth|InvigorationsApplied': counter };
    for (const [s, [b, a]] of Object.entries(spent)) changes[H + s] = [b * 10, a * 10];
    return { at, sourceTime: at, changes, invigorated: Object.fromEntries(infused.map(t => [P + t, at + 7 * DAY - 600000])) };
  };
  T('infusion costs: learned per Warframe and week from a lone infusion; the third of a shared import is worked out once the other two showed the same cost in two weeks, even on its first infusion', () => {
    const log = [
      entry(0, [0, 1], { Oxides: [90, 45], Calx: [60, 30] }, ['Cowgirl/Cowgirl']),           // week 1: Mesa 45% Oxides, 30% Calx
      entry(1, [1, 2], { Biotics: [90, 28], Bile: [70, 50] }, ['Nova/Nova']),                  // week 1: Nova 62% Biotics, 20% Bile
      entry(7, [2, 3], { Oxides: [95, 50], Calx: [80, 50] }, ['Cowgirl/Cowgirl']),             // week 2: Mesa the same
      entry(8, [3, 4], { Biotics: [100, 38], Bile: [60, 40] }, ['Nova/Nova']),                 // week 2: Nova the same
      // week 3: Mesa, Nova and Gara before one login: 45 Oxides + 30 Calx + 62 Biotics + 20 Bile + Gara's 33 Calx + 70 Pheromones
      entry(14, [4, 7], { Oxides: [100, 55], Calx: [90, 27], Biotics: [100, 38], Bile: [60, 40], Pheromones: [90, 20] }, ['Cowgirl/Cowgirl', 'Nova/Nova', 'Glass/Glass'])];
    const c = A.infusionCosts(A.infusions(log, ARS)), gara = c.costs.find(x => x.frame === 'Gara');
    const mesa1 = c.costs.find(x => x.frame === 'Mesa' && x.how === 'seen');
    return c.byFrame.Mesa.stable === true && c.byFrame.Nova.stable === true && mesa1.cost.Oxides === 45 && mesa1.cost.Calx === 30 &&
      gara && gara.how === 'inferred' && Object.keys(gara.cost).sort().join() === 'Calx,Pheromones' && gara.cost.Calx === 33 && gara.cost.Pheromones === 70 &&
      c.byFrame.Gara.stable === null && c.conflicts.length === 0 && c.lookup('Mesa', 999).how === 'same in 2 weeks';
  });
  // (s54) Things such as these showed under their internal names.
  T('names: a thing the game data gives no name takes Pantheon\'s own, and a name the game data has wins', () => {
    const n = A.buildNames([{ id: '/Lotus/Weapons/Tenno/Bayonet/TnBayonetRifleWeapon', name: 'Vinquibus', category: 'Primary' }, { id: '/Lotus/Types/Friendly/Pets/BeastWeapons/SmeetaPetWeapon', name: 'Named By The Game', category: 'Companion weapon' }]);
    return n.name('/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon') === 'Vinquibus (melee)' && n.name('/Lotus/Types/Friendly/Pets/BeastWeapons/PanzerVulpaphylaPetWeapon') === 'Claws (Panzer Vulpaphyla)' &&
      n.name('/Lotus/Types/Friendly/Pets/BeastWeapons/SmeetaPetWeapon') === 'Named By The Game' && n.name('/Lotus/Upgrades/Mods/Warframe/AvatarPowerToHealthOnDeathMod') === 'Quick Thinking' &&
      n.name('/Lotus/Powersuits/Yareli/BoardSuit') === 'Merulina' && n.name('/Lotus/Nothing/Here') === null;
  });
  T('infusion costs: a cost that changed between weeks is not used for another week (no inference); a refilled window is not learned from; a shared import that leaves no two 20-90% secretions is a conflict', () => {
    const log = [
      entry(0, [0, 1], { Oxides: [90, 45], Calx: [60, 30] }, ['Cowgirl/Cowgirl']),
      entry(7, [1, 2], { Oxides: [90, 30], Calx: [60, 30] }, ['Cowgirl/Cowgirl']),             // Mesa week 2: 60% Oxides, 30% Calx (changed)
      entry(8, [2, 3], { Biotics: [90, 28], Bile: [20, 40] }, ['Nova/Nova']),                  // Bile went up: fed in the same window
      entry(14, [3, 5], { Oxides: [100, 55], Calx: [90, 30], Pheromones: [90, 20] }, ['Cowgirl/Cowgirl', 'Glass/Glass'])];
    const c = A.infusionCosts(A.infusions(log, ARS));
    const bad = A.infusionCosts(A.infusions([
      entry(0, [0, 1], { Oxides: [90, 45], Calx: [60, 30] }, ['Cowgirl/Cowgirl']), entry(7, [1, 2], { Oxides: [90, 45], Calx: [60, 30] }, ['Cowgirl/Cowgirl']),
      entry(14, [2, 4], { Oxides: [100, 50], Calx: [90, 55] }, ['Cowgirl/Cowgirl', 'Glass/Glass'])], ARS));   // leaves 5% Oxides, 5% Calx for Gara
    return c.byFrame.Mesa.stable === false && !c.costs.some(x => x.frame === 'Gara') && !c.costs.some(x => x.frame === 'Nova') && c.lookup('Mesa', 999) === null &&
      bad.conflicts.length === 1 && /Gara/.test(bad.conflicts[0].reason) && !bad.costs.some(x => x.frame === 'Gara');
  });
  // (s57) Untouched veiled Rivens are stacks in RawUpgrades (the game's "Melee Riven Mod" with its count): counted apart from the
  // Rivens list, which keeps the ones under way or unveiled; mods in RawUpgrades are counted as before.
  T('account: veiled Riven stacks are read apart from Rivens and mods', () => {
    const inv = { Suits: [], RawUpgrades: [{ ItemType: '/Lotus/Upgrades/Mods/Randomized/RawMeleeRandomMod', ItemCount: 7 }, { ItemType: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', ItemCount: 3 }],
      Upgrades: [{ ItemType: '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', ItemId: { $oid: 'r1' }, UpgradeFingerprint: '{"challenge":{"Progress":2,"Required":5}}' }] };
    const a = A.buildAccount(inv, []);
    return a.veiledRivens.length === 1 && a.veiledRivens[0].count === 7 && a.rivens.length === 1 && a.rivens[0].veiled
      && a.mods.some(m => /WeaponDamageAmountMod/.test(m.type) && m.copies === 3) && !a.mods.some(m => /Randomized/.test(m.type));
  });
  // (s57) The Mods screen's RECENT sort: when the newest copy at each rank was got, from the time in its ItemId (an
  // Upgrades copy) or its stack's LastAdded (RawUpgrades), unix seconds. Made-up ids: 0x60000000 and 0x61000000.
  T('account: each mod rank keeps when its newest copy was got', () => {
    const inv = { Suits: [], RawUpgrades: [{ ItemType: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', ItemCount: 5, LastAdded: { $oid: '60000000aaaaaaaaaaaaaaaa' } },
      { ItemType: '/Lotus/Upgrades/Mods/Randomized/RawMeleeRandomMod', ItemCount: 2, LastAdded: { $oid: '61000000aaaaaaaaaaaaaaaa' } }],
      Upgrades: [{ ItemType: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', ItemId: { $oid: '5f000000bbbbbbbbbbbbbbbb' }, UpgradeFingerprint: '{"lvl":3}' },
        { ItemType: '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', ItemId: { $oid: '61000000cccccccccccccccc' }, UpgradeFingerprint: '{"lvl":3}' }] };
    const m = A.buildAccount(inv, []).mods.find(x => /WeaponDamageAmountMod/.test(x.type)), v = A.buildAccount(inv, []).veiledRivens[0];
    // (and the cards the game shows: the unranked stack apart from copies with their own ItemId, at any rank)
    const g = (rank, stack) => m.groups.find(x => x.rank === rank && x.stack === stack);
    return m.ranks[0] === 5 && m.ranks[3] === 2 && m.added[0] === 0x60000000 && m.added[3] === 0x61000000 && v.added === 0x61000000
      && m.groups.length === 2 && g(0, true).count === 5 && g(3, false).count === 2 && g(3, false).added === 0x61000000;
  });
  // (s57) An unranked copy fitted in a build stays in its stack and the build names it by path: the game shows it as a
  // card of its own, once however many slots name it (the owner: that mark means "that copy of that mod is installed").
  T('account: an unranked copy fitted in builds is one installed card apart from its stack', () => {
    const P = '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod';
    const inv = { Suits: [], RawUpgrades: [{ ItemType: P, ItemCount: 5, LastAdded: { $oid: '60000000aaaaaaaaaaaaaaaa' } }, { ItemType: '/Lotus/Upgrades/Mods/Rifle/WeaponReloadSpeedMod', ItemCount: 2 }],
      LongGuns: [{ ItemType: '/Lotus/Weapons/Tenno/Rifle/Rifle', ItemId: { $oid: 'g1' }, Configs: [{ Upgrades: [P, '', ''] }, { Upgrades: ['', P] }] }] };
    const mods = A.buildAccount(inv, []).mods, m = mods.find(x => x.type === P), o = mods.find(x => /WeaponReloadSpeedMod/.test(x.type));
    const st = m.groups.find(g => g.stack), inst = m.groups.find(g => g.installed);
    return m.copies === 5 && st.count === 4 && inst.count === 1 && inst.rank === 0 && m.groups.length === 2 && o.groups.length === 1 && !o.groups[0].installed;
  });
  // (s57) A ranked copy a build uses (its ItemId in Configs) is a card of its own too, apart from the same rank's others
  // (in the game: a maxed copy, and a maxed copy of the same mod installed beside it). Made-up ids.
  T('account: a ranked copy a build uses is its own installed group', () => {
    const P = '/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod', fp = '{"lvl":10}';
    const inv = { Suits: [], Upgrades: [{ ItemType: P, ItemId: { $oid: 'aa1' }, UpgradeFingerprint: fp }, { ItemType: P, ItemId: { $oid: 'aa2' }, UpgradeFingerprint: fp }],
      LongGuns: [{ ItemType: '/Lotus/Weapons/Tenno/Rifle/Rifle', ItemId: { $oid: 'g1' }, Configs: [{ Upgrades: ['aa2'] }] }] };
    const m = A.buildAccount(inv, []).mods.find(x => x.type === P);
    return m.copies === 2 && m.groups.length === 2 && m.groups.some(g => g.rank === 10 && g.installed && g.count === 1) && m.groups.some(g => g.rank === 10 && !g.installed && g.count === 1);
  });
  // (s57) RIVEN CAPACITY: 15, 30 more at Mastery Rank 30, and the bought or given slots (RandomModBin.Extra); unknown
  // without RandomModBin. Made-up numbers.
  T('account: Riven capacity is 15, 30 at MR 30, and the extra slots', () => {
    const at = (mr, bin) => A.buildAccount(Object.assign({ Suits: [], PlayerLevel: mr }, bin === undefined ? {} : { RandomModBin: bin }), []).rivenCapacity;
    return at(30, { Extra: 12 }) === 57 && at(29, { Extra: 12 }) === 27 && at(12, {}) === 15 && at(30) === null;
  });
  // (s57) The glyph the player shows, for the home page: a game id or ''. Made-up ids.
  T('account: the chosen glyph is kept as its game id; anything else is no glyph', () => {
    const g = v => A.buildAccount(Object.assign({ Suits: [], PlayerLevel: 4 }, v === undefined ? {} : { ActiveAvatarImageType: v }), []).summary.glyph;
    return g('/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph') === '/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph' && g() === '' && g('<b>') === '' && g(5) === '' && g('/Lotus/../x') === '';
  });
  // (s58, plan 39 B) Slot bins, trades left, the pledged syndicate and unspent intrinsic points. Made-up numbers.
  T('account: free slots per kind, trades left, pledged syndicate; unknown when the file has none', () => {
    const s = A.buildAccount({ Suits: [{ ItemType: '/Lotus/Powersuits/Test/F', ItemId: { $oid: 'a1' }, XP: 0 }], LongGuns: [], Pistols: [], Melee: [], PlayerLevel: 9,
      SuitBin: { Extra: 3, Slots: 0 }, WeaponBin: { Extra: 10, Slots: 4 }, CrewMemberBin: { Slots: 1 }, TradesRemaining: 7, SupportedSyndicate: 'RedVeilSyndicate' }, []).summary;
    const none = A.buildAccount({ Suits: [], PlayerLevel: 9 }, []).summary;
    const w = s.slots.find(b => b.key === 'WeaponBin'), f = s.slots.find(b => b.key === 'SuitBin'), c = s.slots.find(b => b.key === 'CrewMemberBin');
    return s.slots.length === 3 && f.free === 0 && f.held === 1 && f.bought === 3 && w.free === 4 && w.held === 0 && c.held === null && c.bought === 0 &&
      s.tradesLeft === 7 && s.pledged === 'Red Veil' && none.slots === null && none.tradesLeft === null && none.pledged === null &&
      A.slotFor(s.slots, 'Warframe') === f && A.slotFor(s.slots, 'Melee') === w && A.slotFor(s.slots, 'Mod') === null && A.slotFor(null, 'Warframe') === null;
  });
  T('account: unspent intrinsic points are thousandths, and say which next ranks they pay for', () => {
    const ip = A.intrinsicPoints({ PlayerSkills: { LPP_SPACE: 2999, LPS_PILOTING: 10, LPS_GUNNERY: 4, LPP_DRIFTER: 12000, LPS_DRIFT_COMBAT: 9, LPS_DRIFT_RIDING: 10, LPS_DRIFT_ENDURANCE: 2 } });
    return ip.railjack.points === 2 && ip.railjack.next.length === 1 && ip.railjack.next[0].cost === 5 && ip.railjack.affordable.length === 0 &&
      ip.drifter.points === 12 && ip.drifter.next.map(n => n.cost).join() === '3,10' && ip.drifter.affordable.length === 2 &&
      A.intrinsicPoints({ PlayerSkills: { LPS_PILOTING: 3 } }) === null && A.intrinsicPoints({}) === null;
  });
  // (s58, plan 39 B) Config slots bought, a weapon's second mode and the market price of a full bin. Made-up ids.
  T('account: config slots bought, the second mode of a weapon, and slot prices', () => {
    const a = A.buildAccount({ Suits: [{ ItemType: '/Lotus/Powersuits/Test/F', ItemId: { $oid: 'f1' }, XP: 0, ModSlotPurchases: 2, CustomizationSlotPurchases: 1 },
      { ItemType: '/Lotus/Powersuits/Test/G', ItemId: { $oid: 'f2' }, XP: 0 }],
      LongGuns: [{ ItemType: '/Lotus/Weapons/Test/Rifle', ItemId: { $oid: 'r1' }, XP: 0, AltWeaponModeId: { $oid: 'm1' } }],
      Melee: [{ ItemType: '/Lotus/Weapons/Test/Blade', ItemId: { $oid: 'm1' }, XP: 0, AltWeaponModeId: { $oid: 'r1' } }],
      PlayerLevel: 9, SuitBin: { Extra: 0, Slots: 0 }, OperatorAmpBin: { Extra: 0, Slots: 0 } }, []);
    const f = a.arsenal.find(x => x.id === 'f1'), g = a.arsenal.find(x => x.id === 'f2'), r = a.arsenal.find(x => x.id === 'r1');
    const bin = k => a.summary.slots.find(b => b.key === k);
    return f.configSlots.mods === 5 && f.configSlots.modsBought === 2 && f.configSlots.looks === 4 && f.configSlots.looksBought === 1 && g.configSlots === null &&
      r.altMode === 'm1' && f.altMode === null && bin('SuitBin').price.platinum === 20 && bin('SuitBin').price.slots === 1 && bin('OperatorAmpBin').price === null;
  });
  // (s58, plan 39 C and D) Made-up records in the shape of the game's.
  const recCat = [{ id: '/Lotus/Powersuits/Jade/Jade', name: 'Nyx', category: 'Warframe' }, { id: '/Lotus/Powersuits/Trapper/Trapper', name: 'Vauban Prime', category: 'Warframe' },
    { id: '/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hind/KuvaHind', name: 'Kuva Hind', category: 'Primary' }];
  const recInv = {
    NemesisHistory: [
      { fp: 1, manifest: '/Lotus/Types/Game/Nemesis/KuvaLich/KuvaLichManifest', KillingSuit: '/Lotus/Powersuits/Trapper/Trapper', BirthNode: 'SolNode1', Rank: 4, k: false, d: { $date: { $numberLong: '1000' } } },
      { fp: 2, manifest: '/Lotus/Types/Game/Nemesis/KuvaLich/KuvaLichManifestVersionThree', KillingSuit: '/Lotus/Powersuits/Jade/Jade', BirthNode: 'SolNode2', Rank: 2, k: true, Weakened: true, PrevOwners: 1, d: { $date: { $numberLong: '3000' } } },
      { fp: 3, manifest: '/Lotus/Types/Enemies/Corpus/Lawyers/LawyerManifest', KillingSuit: '/Lotus/Powersuits/Trapper/Trapper', Rank: 0, k: false, Traded: true, d: { $date: { $numberLong: '2000' } } },
      { fp: 4, manifest: '/Lotus/Types/Enemies/InfestedLich/InfestedLichManifest', Faction: 'FC_GRINEER', Rank: 3, k: true, d: { $date: { $numberLong: '4000' } } },
      { fp: 5, manifest: '/Lotus/Types/Game/Something/Else' }],
    KuvaKeys: [{ ItemType: '/Lotus/Types/Items/KuvaKeys/KuvaKeyOne', Seed: 1 }, { ItemType: '/Lotus/Types/Items/KuvaKeys/KuvaKeyOne', Seed: 2 }],
    DeathMarks: ['/Lotus/Language/Bosses/BossTheRaptor'], NemesisAbandonedRewards: ['/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hind/KuvaHind'],
    CollectibleSeries: [{ CollectibleType: '/Lotus/Objects/Orokin/Props/CollectibleSeriesOne', Count: 25, ReqScans: 56 }],
    LibraryPersonalProgress: [{ TargetType: '/Lotus/Types/Game/Library/Targets/Research5Target', Scans: 10, Completed: true }],
    CompletedJobs: [{ JobId: '/Lotus/Types/Gameplay/Eidolon/Jobs/AttritionBounty_2_CetusHub4_1', StageCompletions: [1, 1, 1] },
      { JobId: '/Lotus/Types/Gameplay/Eidolon/Jobs/CaptureBounty_1_CetusHub4_1', StageCompletions: [1, 0, 1] },
      { JobId: '/Lotus/Types/Gameplay/Venus/Jobs/SomeBounty', StageCompletions: [1] }],
    CompletedJobChains: [{ LocationTag: 'EudicoHeists', Jobs: ['a', 'b', 'c', 'd'] }], FactionScores: [1, 2], HandlerPoints: 7,
    KubrowPets: [{ ItemType: '/Lotus/Types/Game/KubrowPet/RetrieverKubrowPetPowerSuit', ItemId: { $oid: 'k1' }, Details: { Name: 'Made Up', IsMale: false, IsPuppy: true, PuppyDaysLeft: 2,
      Size: 0.9, PrintsRemaining: 3, HasCollar: true, Status: 'STATUS_STASIS', HatchDate: { $date: { $numberLong: '5000' } },
      DominantTraits: { Personality: '/Lotus/Types/Game/KubrowPet/RetrieverKubrowPetPowerSuit', BodyType: '/Lotus/Types/Game/KubrowPet/BodyTypes/KubrowPetHeavyBodyType', FurPattern: '/Lotus/Types/Game/KubrowPet/Patterns/KubrowPetPatternC' },
      RecessiveTraits: { Personality: '/Lotus/Types/Game/KubrowPet/HunterKubrowPetPowerSuit' } } }],
    CrewMembers: [{ ItemType: '/Lotus/Types/Game/CrewShip/CrewMember/PerrinCrewMemberGeneratorMedium', AssignedRole: 4, XP: 0,
      SkillEfficiency: { PILOTING: { Assigned: 1 }, COMBAT: { Assigned: 3 } } }],
    SpectreLoadouts: [{ ItemType: '/Lotus/Types/Restoratives/Consumable/SilverSpectre', Suits: '/Lotus/Powersuits/Jade/Jade', LongGuns: '/x/Gun' }],
    Wishlist: ['/Lotus/Types/StoreItems/Boosters/AffinityBooster30DayStoreItem', 'not a path'],
    DuviriInfo: { Seed: 9, NumCompletions: 4 },
    DescentRewards: [{ Category: 'DM_COH_NORMAL', Expiry: { $date: { $numberLong: '9000' } }, FloorClaimed: 6,
      PendingRewards: [{ FloorCheckpoint: 7, Rewards: [{ StoreItem: '/Lotus/StoreItems/Types/Items/MiscItems/Maphica', ItemCount: 15 }] }] }]
  };
  const rec = A.buildAccount(recInv, recCat);
  T('adversaries: the Codex list, newest first: kind by manifest, progenitor by the catalogue (Jade is Nyx), its element, rank + 1, vanquished, converted or traded', () => {
    const a = rec.adversaries;
    return a.length === 4 && a[0].kind === 'coda' && a[0].element === null && a[0].faction === 'FC_GRINEER' && a[0].status === 'Vanquished'
      && a[1].kind === 'kuva' && a[1].progenitor === 'Nyx' && a[1].element === 'Radiation' && a[1].rank === 3 && a[1].weakened === true && a[1].previousOwners === 1
      && a[2].kind === 'sister' && a[2].status === 'Traded' && a[2].element === 'Heat' && a[3].status === 'Converted' && a[3].rank === 5 && a[3].birthNode === 'SolNode1'
      && A.progenitorElement('Excalibur Umbra') === 'Electricity' && A.progenitorElement('Not A Frame') === null;
  });
  T('adversaries: Requiem relics counted, death marks as boss names, the weapons left on abandoned adversaries named', () => {
    const x = rec.adversaryExtras;
    return x.relics.length === 1 && x.relics[0].count === 2 && x.deathMarks[0] === 'The Raptor' && x.abandoned[0].name === 'Kuva Hind';
  });
  T('records: collectibles scanned of needed, Simaris research, bounties per place with all stages done, job chains', () => {
    const r = rec.records, cetus = r.bounties.find(b => /Cetus/.test(b.place));
    return r.collectibles[0].scanned === 25 && r.collectibles[0].needed === 56 && r.research[0].done === true && r.research[0].scans === 10
      && cetus.done === 1 && cetus.stages === 5 && r.bounties.some(b => /Fortuna/.test(b.place) && b.done === 1)
      && r.chains[0].jobs === 4 && /Profit-Taker/.test(r.chains[0].name) && r.handlerPoints === 7 && r.factionScores.length === 2;
  });
  T('beasts: genetics, imprints left, puppy days, collar and stasis; the name the player gave is never kept', () => {
    const b = rec.beasts[0];
    return rec.beasts.length === 1 && b.male === false && b.puppy === true && b.puppyDaysLeft === 2 && b.imprintsLeft === 3 && b.collar === true && b.inStasis === true
      && b.dominant.personality === 'Retriever' && b.recessive.personality === 'Hunter' && /Heavy/.test(b.dominant.body) && b.hatchedAt === 5000
      && JSON.stringify(rec.beasts).indexOf('Made Up') < 0;
  });
  T('crew, Specters, wishlist, Duviri and the Descendia floor rewards are read', () => {
    const c = rec.crew[0], d = rec.kairos.descent[0];
    return c.syndicate === 'The Perrin Sequence' && c.grade === 'Medium' && c.role === 4 && c.skills.combat === 3 && c.skills.piloting === 1 && c.skills.gunnery === 0
      && rec.specters[0].frame === '/Lotus/Powersuits/Jade/Jade' && rec.specters[0].melee === null
      && rec.wishlist.length === 1 && rec.wishlist[0].id === '/Lotus/Types/Boosters/AffinityBooster30DayStoreItem' && rec.duviri.runs === 4
      && d.rewards.length === 1 && d.rewards[0].floor === 7 && d.rewards[0].items[0].count === 15
      && A.buildAccount({}, []).duviri === null && A.buildAccount({}, []).adversaries.length === 0;
  });
  // (Bug hunt 2026-12-17, BH-002, BH-006) Mastered = the mastery XP the file lists (XPInfo) has reached the top rank, as
  // Lugh counts it: 30 squared times 1,000 for a Warframe (900,000), 40 squared times 500 for a rank-40 weapon (800,000).
  // An entry in the list alone is not enough: it holds everything that ever gained XP. XP below 0 is rank 0, not NaN.
  T('account (bug hunt BH-002, BH-006): an item is mastered when its mastery XP reaches the top rank, not when it merely has some; negative XP is rank 0', () => {
    const kuva = '/Lotus/Weapons/Grineer/KuvaLich/UpgradeTypes/InnateDamageRandomMod';
    const a = A.buildAccount({
      Suits: [{ ItemId: { $oid: 'x1' }, ItemType: '/Made/Up/FrameA', XP: 0 }, { ItemId: { $oid: 'x2' }, ItemType: '/Made/Up/FrameB', XP: 50000 },
        { ItemId: { $oid: 'x3' }, ItemType: '/Made/Up/FrameC', XP: 900000 }, { ItemId: { $oid: 'x4' }, ItemType: '/Made/Up/FrameD', XP: -5 }],
      LongGuns: [{ ItemId: { $oid: 'x5' }, ItemType: '/Made/Up/KuvaGunA', UpgradeType: kuva, XP: 0 }, { ItemId: { $oid: 'x6' }, ItemType: '/Made/Up/KuvaGunB', UpgradeType: kuva, XP: 0 }],
      XPInfo: [{ ItemType: '/Made/Up/FrameA', XP: 900000 }, { ItemType: '/Made/Up/FrameB', XP: 50000 }, { ItemType: '/Made/Up/KuvaGunA', XP: 450000 }, { ItemType: '/Made/Up/KuvaGunB', XP: 800000 }]
    }, []);
    const m = t => (a.arsenal.find(x => x.type === t) || {}).mastered, r = t => (a.arsenal.find(x => x.type === t) || {}).rank;
    // A: Forma'd back to 0 XP but its 900,000 is in the list: mastered. B: 50,000 (rank 7): levelling. C: not in the list
    // yet, but its own 900,000 is rank 30: mastered. D: -5 XP: rank 0, not mastered. Kuva A: 450,000 is rank 30 of 40.
    return m('/Made/Up/FrameA') === true && m('/Made/Up/FrameB') === false && r('/Made/Up/FrameB') === 7 && m('/Made/Up/FrameC') === true &&
      m('/Made/Up/FrameD') === false && r('/Made/Up/FrameD') === 0 && m('/Made/Up/KuvaGunA') === false && m('/Made/Up/KuvaGunB') === true &&
      a.summary.levelled === 4 && !('mastered' in a.summary);
  });
})(window.PantheonTest);

(function (T) {
  // (wave F [23]) The last unnamed account items get names from what the game's package files say picks them up.
  const G = window.PantheonGameData;
  T('game data: the Mastery test pickup, the Cambion Drift encounter part and the Captura clan glyph are named; Taxon\'s precept keeps its plain name', () => {
    const rows = G.buildCatalogue({ ExportUpgrades: { ExportUpgrades: [] } }), by = id => rows.find(r => r.id === id) || {};
    return by('/Lotus/Types/Items/MiscItems/BasicMiscItem').name === 'Mastery test pickup' && by('/Lotus/Types/Gameplay/InfestedMicroplanet/EncounterObjects/TestPartItem').name === 'Cambion Drift encounter part'
      && by('/Lotus/Types/Restoratives/Consumable/GuildGlyphConsumableNoCharges').name === 'Clan Glyph (Captura)' && by('/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack').category === 'Mod';
  });
})(window.PantheonTest);
// (2026-12-19, polish pass) The arsenal's kinds in the game's own order, names A to Z within each (made-up items).
(function (T) {
  const A = window.PantheonAccount;
  T('Account: the arsenal lists Warframes, Primary, Secondary, Melee in that order, then the other kinds', () => {
    const it = (t, n) => ({ ItemType: t, XP: 0, ItemId: { $oid: 'b' + n } });
    const acc = A.buildAccount({ Melee: [it('/Lotus/Weapons/MadeUp/Zed', 1), it('/Lotus/Weapons/MadeUp/Axe', 2)], Pistols: [it('/Lotus/Weapons/MadeUp/Gun', 3)],
      LongGuns: [it('/Lotus/Weapons/MadeUp/Rifle', 4)], Suits: [it('/Lotus/Powersuits/MadeUp/Frame', 5)], SpaceSuits: [it('/Lotus/Powersuits/MadeUp/Wing', 6)] }, []);
    const kinds = [...new Set(acc.arsenal.map(a => a.group))], melee = acc.arsenal.filter(a => a.group === 'Melee').map(a => a.name);
    return kinds.join() === 'Warframes,Primary,Secondary,Melee,Archwing' && melee.join() === 'Axe,Zed';
  });
})(window.PantheonTest);
// (2026-12-19) Items with more than eight mod slots: the whole list in reverse, by the item's own count (made-up items).
(function (T) {
  const A = window.PantheonAccount;
  T('Account: a Hound that is part of a Warframe has ten mod slots and a Necramech twelve, each read in reverse of the file as a companion is (the file\'s first is the game\'s last); its weapon keeps eight', () => {
    const up = (id, type) => ({ ItemId: { $oid: id }, ItemType: type, UpgradeFingerprint: JSON.stringify({ lvl: 1 }) });
    const ids = n => Array.from({ length: n }, (_, i) => 'u' + i);
    const inv = { Upgrades: ids(12).map((id, i) => up(id, '/Lotus/Upgrades/Mods/MadeUp/Mod' + i)),
      SpecialItems: [{ ItemId: { $oid: 'h1' }, ItemType: '/Lotus/Powersuits/MadeUp/Hound/MadeUpHoundSuit', XP: 0, Configs: [{ Upgrades: ids(10) }] },
        { ItemId: { $oid: 'k1' }, ItemType: '/Lotus/Powersuits/MadeUp/Kavat/MadeUpKavatPowerSuit', XP: 0, Configs: [{ Upgrades: ids(10) }] },
        { ItemId: { $oid: 'h2' }, ItemType: '/Lotus/Powersuits/MadeUp/Hound/MadeUpHoundWeapon', XP: 0, Configs: [{ Upgrades: ids(10) }] }],
      MechSuits: [{ ItemId: { $oid: 'n1' }, ItemType: '/Lotus/Powersuits/MadeUp/MadeUpMech', XP: 0, Configs: [{ Upgrades: ids(12) }] }] };
    const acc = A.buildAccount(inv, []), cfg = t => acc.arsenal.find(a => a.type === t).builds[0], n = s => (s ? Number(s.type.replace(/^.*Mod/, '')) : null);
    const hound = cfg('/Lotus/Powersuits/MadeUp/Hound/MadeUpHoundSuit'), kavat = cfg('/Lotus/Powersuits/MadeUp/Kavat/MadeUpKavatPowerSuit');
    const weapon = cfg('/Lotus/Powersuits/MadeUp/Hound/MadeUpHoundWeapon'), mech = cfg('/Lotus/Powersuits/MadeUp/MadeUpMech');
    return hound.mods.map(n).join() === '9,8,7,6,5,4,3,2,1,0' && !hound.extra && kavat.mods.length === 10 && kavat.mods[0].type.endsWith('Mod9') &&
      mech.mods.map(n).join() === '11,10,9,8,7,6,5,4,3,2,1,0' && !mech.extra &&
      weapon.mods.map(n).join() === '7,6,5,4,3,2,1,0' && weapon.extra.map(n).join() === '8,9';
  });
})(window.PantheonTest);
// (2026-12-19) Names the account fell back to the path for (made-up items, DE's public paths).
(function (T) {
  const A = window.PantheonAccount;
  T('Account: plain Sevagoth\'s Shadow and Laika\'s Stena-Zix have their game names; a Predasite or Vulpaphyla is named after its own type, not its antigen, and its parts are still listed; a MOA still after its head', () => {
    const P = '/Lotus/Types/Friendly/Pets/CreaturePets/', D = P + 'CreaturePetParts/Deimos/', it = (t, n, more) => Object.assign({ ItemType: t, XP: 0, ItemId: { $oid: 'n' + n } }, more || {});
    const cat = [{ id: P + 'MadeUpPredatorKubrowPetPowerSuit', name: 'Made Up Predasite', category: 'Companion' }, { id: D + 'MadeUpAntigen', name: 'MADE UP ANTIGEN', category: 'Companion part' },
      { id: D + 'MadeUpMutagen', name: 'MADE UP MUTAGEN', category: 'Companion part' }, { id: '/Made/Up/MoaPetHeadA', name: 'Made Up Moa', category: 'Companion part' }];
    const acc = A.buildAccount({ SpecialItems: [it('/Lotus/Powersuits/Wraith/Reaper', 1), it('/Lotus/Powersuits/Brysko/Hound/BryskoHoundWeapon', 2)],
      KubrowPets: [it(P + 'MadeUpPredatorKubrowPetPowerSuit', 3, { ModularParts: [D + 'MadeUpAntigen', D + 'MadeUpMutagen'] })],
      MoaPets: [it('/Made/Up/MoaPetPowerSuit', 4, { ModularParts: ['/Made/Up/MoaPetLegA', '/Made/Up/MoaPetHeadA'] })] }, cat);
    const by = t => acc.arsenal.find(a => a.type === t) || {}, pred = by(P + 'MadeUpPredatorKubrowPetPowerSuit');
    return by('/Lotus/Powersuits/Wraith/Reaper').name === 'Sevagoth\'s Shadow' && by('/Lotus/Powersuits/Brysko/Hound/BryskoHoundWeapon').name === 'Stena-Zix' &&
      pred.name === 'Made Up Predasite' && pred.parts.join() === 'MADE UP ANTIGEN,MADE UP MUTAGEN' && pred.picture === P + 'MadeUpPredatorKubrowPetPowerSuit' &&
      by('/Made/Up/MoaPetPowerSuit').name === 'Made Up Moa';
  });
  T('Account: an Amp goes by its prism wherever DE files it, and the Mote Amp (its own prism, scaffold and brace, all "Mote") is named as the whole Amp, which the Operator tab opens', () => {
    const A2 = window.PantheonAccount, AMP = '/Lotus/Weapons/Sentients/';
    const cat = [[AMP + 'SentTrainingAmplifier/SentAmpTrainingGrip', 'Mote Brace'], [AMP + 'SentTrainingAmplifier/SentAmpTrainingChassis', 'Mote Scaffold'], [AMP + 'SentTrainingAmplifier/SentAmpTrainingBarrel', 'Mote Prism'],
      ['/L/Amp/Set1/Grip/A', 'Certus Brace'], ['/L/Amp/Set1/Chassis/A', 'Propa Scaffold'], ['/L/Amp/Set1/Barrel/A', 'Raplak Prism'], ['/L/Amp/Odd/Thing', 'Odd Prism']].map(([id, name]) => ({ id, name, category: 'Weapon', entry: {} }));
    const acc = A2.buildAccount({ OperatorAmps: [
      { ItemType: AMP + 'SentTrainingAmplifier/OperatorTrainingAmpWeapon', XP: 0, ModularParts: [AMP + 'SentTrainingAmplifier/SentAmpTrainingGrip', AMP + 'SentTrainingAmplifier/SentAmpTrainingChassis', AMP + 'SentTrainingAmplifier/SentAmpTrainingBarrel'] },
      { ItemType: AMP + 'OperatorAmplifiers/OperatorAmpWeapon', XP: 0, ModularParts: ['/L/Amp/Set1/Grip/A', '/L/Amp/Set1/Chassis/A', '/L/Amp/Set1/Barrel/A'] },
      { ItemType: AMP + 'OperatorAmplifiers/OperatorAmpWeapon', XP: 0, ModularParts: ['/L/Amp/Set1/Grip/A', '/L/Amp/Odd/Thing'] }] }, cat).arsenal;
    const by = p => acc.find(a => a.parts.includes(p)) || {}, mote = by('Mote Prism'), raplak = by('Propa Scaffold'), odd = by('Odd Prism');
    const amps = { 'Mote Amp': { part: 'whole', attacks: [{ name: 'Normal Attack', damage: { Void: 100 } }] }, 'Raplak Prism': { part: 'prism' }, 'Propa Scaffold': { part: 'scaffold' } };
    return mote.name === 'Mote Amp' && mote.parts[0] === 'Mote Prism' && mote.picture === AMP + 'SentTrainingAmplifier/SentAmpTrainingBarrel' &&
      raplak.name === 'Raplak Prism' && odd.name === 'Odd Prism' && window.PantheonAmp.fromOwned(amps, mote.parts, mote.name).whole === 'Mote Amp' &&
      window.PantheonAmp.fromOwned(amps, raplak.parts, raplak.name).prism === 'Raplak Prism';
  });
  T('Account: a companion that is part of a Warframe (a Hound or Kavat SpecialItem) ranks as a companion, 1000 x rank squared; its weapon and exalted weapons at 500', () => {
    const A2 = window.PantheonAccount, P = '/Lotus/Powersuits/';
    const item = (type, XP) => ({ ItemId: { $oid: type.split('/').pop() }, ItemType: type, XP });
    // 100,000 affinity: rank 10 at 1000 (sqrt 100), rank 14 at 500 (sqrt 200).
    const acc = A2.buildAccount({ SpecialItems: [item(P + 'Made/Hound/MadeHoundSuit', 100000), item(P + 'Made/Kavat/MadeKavatPowerSuit', 100000),
      item(P + 'Made/Hound/MadeHoundWeapon', 100000), item(P + 'Made/MadeBlade', 100000)], Sentinels: [item('/Lotus/Types/Sentinels/Made/MadeSentinel', 100000)] }, []).arsenal;
    const rank = t => (acc.find(a => a.type.endsWith(t)) || {}).rank;
    return rank('MadeHoundSuit') === 10 && rank('MadeKavatPowerSuit') === 10 && rank('MadeHoundWeapon') === 14 && rank('MadeBlade') === 14 && rank('MadeSentinel') === 10;
  });
})(window.PantheonTest);
