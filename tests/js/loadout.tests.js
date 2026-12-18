// Tests for the forge's loadout (app/js/engine/loadout.js), over made-up in-game loadouts and a made-up mission
// history. Ids are 24 hex digits, as the game's are.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('loadout: ' + name, fn);
  const L = window.PantheonLoadout;
  const id = n => String(n).repeat(24).slice(0, 24);
  const FRAME = id('a'), FRAME2 = id('b'), GUN = id('1'), GUN2 = id('2'), PISTOL = id('3'), SWORD = id('4'), BLADE = id('5'), HEAVY = id('6');
  const DAY = 86400000, NOW = 1800000000000;
  const presets = [
    { id: id('c'), name: 'Multipurpose', active: false, items: { frame: FRAME, primary: GUN, secondary: PISTOL, melee: SWORD, exalted: BLADE, archgun: HEAVY }, configs: { frame: 1, primary: 0, secondary: 2, exalted: 0 } },
    { id: id('d'), name: 'Other', active: true, items: { frame: FRAME2, primary: GUN, melee: SWORD }, configs: { frame: 0, primary: 2, melee: 1 } }
  ];
  const use = (slot, itemId) => ({ slot, itemId, xp: 100 });
  const run = (at, used) => ({ endedAt: at, used });

  T('the four tabs hold the owner\'s slots; an in-game loadout fills its slots with the configs it uses', () => {
    const lo = L.fromPreset(presets[0]);
    return L.TABS.map(t => t.id).join() === 'main,companion,archgun,vehicles' && L.TABS[0].groups[0].slots.join() === 'frame,primary,secondary,melee,focus,exalted,exalted2,exalted3,parazon' &&
      L.TABS[3].groups.map(g => g.name + ':' + g.slots.length).join() === 'Archwing:3,Necramech:3,K-Drive:1' && L.TABS.every(t => t.ready) && L.tabOf('kdrive') === 'vehicles' && L.tabOf('melee') === 'main' &&
      lo.source === 'preset' && lo.name === 'Multipurpose' && lo.presetId === id('c') && Object.keys(lo.slots).sort().join() === 'archgun,exalted,frame,melee,primary,secondary' &&
      lo.slots.frame.itemId === FRAME && lo.slots.frame.config === 1 && lo.slots.frame.configFrom === 'Multipurpose' && lo.slots.melee.config === null && lo.slots.melee.configFrom === '' &&
      !L.filled(L.empty()) && L.filled(lo) && !L.filled(L.fromPreset(null));
  });

  T('last used is filled slot by slot from the newest mission that used the slot, with the date on the older ones; exalted items only with the same Warframe', () => {
    const missions = [
      run(NOW - 3 * DAY, [use('SUIT_SLOT', FRAME2), use('SPECIAL_A_SLOT', id('9')), use('MELEE_SLOT', SWORD)]),
      run(NOW - DAY, [use('SUIT_SLOT', FRAME.toUpperCase()), use('LONG_GUN_SLOT', GUN), use('PISTOL_SLOT', PISTOL), use('BOGUS_SLOT', id('7')), use('LONG_GUN_SLOT', 'not an id')]),
      run(NOW - 2 * DAY, [use('SUIT_SLOT', FRAME), use('LONG_GUN_SLOT', GUN2), use('SPECIAL_A_SLOT', BLADE)]),
      { endedAt: NOW, used: [] }, null, { endedAt: NOW, used: [use('BOGUS_SLOT', id('8'))] }
    ];
    const lo = L.lastUsed(missions, presets), s = lo.slots;
    return lo.source === 'last' && lo.at === NOW - DAY && Object.keys(s).sort().join() === 'archgun,exalted,frame,melee,primary,secondary' &&
      s.archgun.itemId === HEAVY && s.archgun.assumed === true && lo.restFrom === 'Multipurpose' &&      // the history has no Arch-gun slot: as the matching loadout has it
      s.frame.itemId === FRAME && s.frame.older === false && s.primary.itemId === GUN && s.secondary.itemId === PISTOL &&
      s.melee.itemId === SWORD && s.melee.older === true && s.melee.at === NOW - 3 * DAY &&
      s.exalted.itemId === BLADE && s.exalted.at === NOW - 2 * DAY && s.exalted.older === true &&
      !L.filled(L.lastUsed([], presets)) && !L.filled(L.lastUsed(null, null)) && L.lastUsed([{ endedAt: NOW, used: [use('BOGUS_SLOT', id('8'))] }], presets).source === '';
  });

  T('a last-used slot takes its config from the in-game loadout that holds most of the same gear, else from the one that is on, else none', () => {
    const missions = [run(NOW, [use('SUIT_SLOT', FRAME), use('LONG_GUN_SLOT', GUN), use('PISTOL_SLOT', PISTOL), use('MELEE_SLOT', SWORD), use('SPECIAL_A_SLOT', BLADE)])];
    const lo = L.lastUsed(missions, presets), s = lo.slots;
    const other = L.lastUsed([run(NOW, [use('SUIT_SLOT', id('e')), use('LONG_GUN_SLOT', GUN), use('PISTOL_SLOT', id('f'))])], presets);
    return L.bestPreset(presets, s).name === 'Multipurpose' && lo.name === 'Multipurpose' &&
      s.frame.config === 1 && s.primary.config === 0 && s.primary.configFrom === 'Multipurpose' && s.secondary.config === 2 && s.exalted.config === 0 &&
      s.melee.config === 1 && s.melee.configFrom === 'Other' &&          // Multipurpose does not say; the other loadout holds the same sword
      other.name === '' && other.slots.frame.config === null && other.slots.primary.config === 2 && other.slots.primary.configFrom === 'Other' && other.slots.secondary.config === null &&
      L.configFor(presets, 'primary', GUN, null).config === 2 && L.configFor(presets, 'primary', GUN, presets[0]).config === 0 && L.configFor(presets, 'primary', id('9'), null) === null &&
      L.bestPreset(presets, {}) === null;
  });

  T('a slot filled by hand: your own copy or anything in the game; the loadout is then your own choice, and another Warframe drops the exalted items', () => {
    const start = L.fromPreset(presets[0]);
    const a = L.put(start, 'primary', { type: '/Lotus/Weapons/Tenno/Rifle/Rifle' });
    const b = L.put(start, 'frame', { itemId: FRAME2.toUpperCase(), type: '/Lotus/Powersuits/Excalibur/Excalibur', config: 2 });
    const c = L.put(start, 'melee', null), d = L.put(null, 'secondary', { itemId: PISTOL }), e = L.put(start, 'nonsense', { type: '/Lotus/X' });
    return a.source === 'own' && a.presetId === '' && a.name === 'Multipurpose' && a.slots.primary.itemId === '' && a.slots.primary.type === '/Lotus/Weapons/Tenno/Rifle/Rifle' && a.slots.primary.config === null &&
      start.slots.primary.itemId === GUN && start.source === 'preset' &&                         // the loadout handed in is not changed
      b.slots.frame.itemId === FRAME2 && b.slots.frame.config === 2 && !b.slots.exalted && !!b.slots.primary &&
      !c.slots.melee && !!c.slots.frame && d.source === 'own' && d.slots.secondary.itemId === PISTOL && !e.slots.nonsense && e.source === 'preset';
  });

  T('step 2: a loadout brings its companion, Parazon, Archwing set and Focus school; the Necramech and K-Drive are the account\'s; last used takes them from the loadout with the same Warframe and says so', () => {
    const PET = id('7'), CLAW = id('8'), KNIFE = id('9'), WING = id('e'), MECH = id('f'), BOARD = id('0a'), WING2 = id('0b');
    const full = Object.assign({}, presets[0], { focus: 'Zenurik', more: { items: { companion: PET, companionWeapon: CLAW, parazon: KNIFE }, configs: { companion: 1, parazon: 0 } } });
    const vehicles = { items: { necramech: MECH, kdrive: BOARD, archwing: WING2 }, configs: { necramech: 0 } };
    const winged = Object.assign({}, full, { more: { items: Object.assign({ archwing: WING }, full.more.items), configs: full.more.configs } });
    const a = L.fromPreset(full, vehicles), b = L.fromPreset(winged, vehicles), c = L.fromPreset(presets[1], null);
    const last = L.lastUsed([run(NOW, [use('SUIT_SLOT', FRAME), use('LONG_GUN_SLOT', GUN)])], [full, presets[1]], vehicles);
    const stranger = L.lastUsed([run(NOW, [use('SUIT_SLOT', id('c1')), use('LONG_GUN_SLOT', GUN)])], [full, presets[1]], vehicles);
    const swapped = L.put(a, 'necramech', { type: '/Lotus/Powersuits/EntratiMech/NechroTech' });
    return a.focus === 'Zenurik' && a.slots.companion.itemId === PET && a.slots.companion.config === 1 && a.slots.companion.configFrom === 'Multipurpose' && a.slots.companionWeapon.config === null &&
      a.slots.parazon.itemId === KNIFE && a.slots.necramech.itemId === MECH && a.slots.necramech.shared === true && a.slots.kdrive.itemId === BOARD &&
      a.slots.archwing.itemId === WING2 && a.slots.archwing.shared === true &&                 // none of its own: the one that is on
      b.slots.archwing.itemId === WING && !b.slots.archwing.shared && c.focus === '' && !c.slots.companion && !c.slots.necramech &&
      last.slots.companion.itemId === PET && last.slots.companion.assumed === true && last.slots.parazon.assumed === true && last.focus === 'Zenurik' && last.restFrom === 'Multipurpose' &&
      last.slots.necramech.assumed === true && last.slots.necramech.shared === true && !last.slots.frame.assumed &&
      stranger.restFrom === '' && !stranger.slots.companion && stranger.focus === '' && stranger.slots.necramech.itemId === MECH &&
      !swapped.slots.necramechExalted && swapped.slots.necramech.type === '/Lotus/Powersuits/EntratiMech/NechroTech' && !swapped.slots.necramech.shared &&
      L.GIVEN.join() === 'exalted,exalted2,exalted3,necramechExalted,parazon,companionClaws' && L.fromPreset(Object.assign({}, full, { more: { items: { companion: PET, companionClaws: CLAW }, configs: {} } }), null).slots.companionClaws.itemId === CLAW &&
      !L.put(L.fromPreset(Object.assign({}, full, { more: { items: { companion: PET, companionClaws: CLAW }, configs: {} } }), null), 'companion', { type: '/Lotus/X' }).slots.companionClaws && L.ITEM_SLOTS.companion.join() === 'Sentinels,KubrowPets,MoaPets';
  });

  T('step 2: the account reader pairs a loadout with its companion, Parazon and Archwing lists by the loadout id, reads the account\'s Necramech and K-Drive, and a Parazon whose places hold game paths', () => {
    const A = window.PantheonAccount, o = n => ({ $oid: id(n) }), slot = (n, mod) => ({ ItemId: o(n), mod });
    const inv = {
      CurrentLoadOutIds: [o('c'), o('c'), o('d'), null],
      LoadOutPresets: {
        NORMAL: [{ ItemId: o('c'), n: 'One', FocusSchool: 'AP_POWER', s: slot('a', 0) }, { ItemId: o('d'), n: 'Two', FocusSchool: 'nonsense', s: slot('b', 1) }],
        SENTINEL: [{ ItemId: o('d'), n: 'Two', s: slot('7', 2), l: slot('8', 0) }, { ItemId: o('c'), n: 'One', s: slot('6', 0), l: { ItemId: { $oid: '000000000000000000000000' } } }, null],
        DATAKNIFE: [{ ItemId: o('c'), n: 'One', s: slot('9', 1), l: slot('5', 0) }],
        ARCHWING: [{ ItemId: o('d'), s: slot('e', 0), l: slot('f', 1), m: slot('1', 0) }, { ItemId: o('ee'), s: slot('2', 0) }],
        MECH: [{ ItemId: o('ff'), s: slot('3', 0), h: slot('4', 1), a: slot('5', 0) }], KDRIVE: [{ ItemId: o('ff'), p: slot('0a', 0), m: slot('0b', 0) }]
      },
      // (s57) the K-Drive slot takes only a board from Hoverboards (the Atomicycle sits in the same place)
      Hoverboards: [{ ItemType: '/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit', ItemId: o('0a') }],
      Upgrades: [{ ItemId: { $oid: 'u1' }, ItemType: '/Lotus/Upgrades/Mods/DataSpike/Potency/GainAntivirusAndSpeedOnUseMod', UpgradeFingerprint: '{"lvl":3}' }],
      DataKnives: [{ ItemType: '/Lotus/Weapons/Tenno/HackingDevices/TnHackingDevice/TnHackingDeviceWeapon', ItemId: o('9'), Configs: [
        { Upgrades: ['/Lotus/Upgrades/Mods/DataSpike/Assassin/OnExecutionBlindMod', '', 'u1', 'gone', 'not/a/path'] }, { Skins: [] }] }]
    };
    const acc = A.buildAccount(inv, []), p = acc.presets, v = acc.vehicles, z = acc.parazon, c0 = z.builds[0];
    const none = A.buildAccount({}, []);
    return p[0].focus === 'Zenurik' && p[1].focus === '' && p[0].more.items.companion === id('6') && !('companionWeapon' in p[0].more.items) && p[0].more.items.parazon === id('9') && p[0].more.configs.parazon === 1 &&
      !('archwing' in p[0].more.items) && p[1].more.items.companion === id('7') && p[1].more.configs.companion === 2 && p[1].more.items.archwingGun === id('f') && p[1].more.configs.archwingGun === 1 && !('parazon' in p[1].more.items) &&
      p[0].items.frame === id('a') && Object.keys(p[0].items).join() === 'frame' &&                    // the first four slots are as before
      v.items.necramech === id('3') && v.items.necramechGun === id('4') && v.configs.necramechGun === 1 && v.items.necramechExalted === id('5') && v.items.kdrive === id('0a') &&
      v.items.archwing === id('e') && v.items.archwingMelee === id('1') &&                             // the Archwing set that is on (CurrentLoadOutIds[2])
      z.name === 'Parazon' && z.id === id('9') && z.builds.length === 1 && c0.missing === 2 &&
      c0.mods.filter(Boolean).map(m => m.type.split('/').pop() + ':' + m.rank).sort().join() === 'GainAntivirusAndSpeedOnUseMod:3,OnExecutionBlindMod:0' &&
      none.parazon === null && Object.keys(none.vehicles.items).length === 0 && none.presets.length === 0;
  });

  T('step 3: set mods on the rest of the loadout are counted for a weapon, its own left to the weapon maths; a Warframe\'s ability buffs become a damage multiplier and a fire rate bonus, counted only while switched on', () => {
    const gear = [{ slot: 'frame', name: 'Excalibur', sets: ['/S/Gladiator', '/S/Gladiator', '/S/Vigilante'] }, { slot: 'primary', name: 'Braton', sets: ['/S/Vigilante', '/S/Vigilante'] },
      { slot: 'melee', name: 'Skana', sets: ['/S/Gladiator'] }, { slot: 'companionWeapon', name: 'Sweeper', sets: ['/S/Vigilante', null] }, { slot: 'archgun', name: 'Grattler', sets: ['/S/Vigilante'] }, null];
    const forPrimary = L.setPieces(gear, 'primary'), forMelee = L.setPieces(gear, 'melee'), whole = L.setPieces(gear, null);
    const measures = [{ name: 'Roar', helminth: true, parts: [{ part: 'Weapon buffs', unit: 'x weapon damage', value: 1.2, multiplier: 1.5 }, { part: 'Crowd control', unit: 'x weapon damage', value: 9, multiplier: 9 }] },
      // (A made-up ability with no rule: Volt's Speed has its own since wave E, melee attack speed only.)
      { name: 'Haste Test', helminth: false, parts: [{ part: 'Weapon buffs', unit: 'x fire rate', value: 1.25 }, { part: 'Weapon buffs', unit: 'critical chance added', value: 0.5 }] },
      { name: 'Eclipse', parts: [{ part: 'Weapon buffs', unit: 'x weapon damage', value: 2, multiplier: 2 }] }, { name: 'None', parts: [{ part: 'Weapon buffs', unit: 'x weapon damage', value: 1, multiplier: 1 }] }, null];
    const buffs = L.abilityBuffs(measures), on = buffs.map(b => Object.assign({ on: true }, b));
    const sum = L.buffSum(on), oneOn = L.buffSum(buffs.map((b, i) => Object.assign({ on: i === 0 }, b)));
    // Done when: the weapon inside the loadout comes out as the same weapon given the same bonus by hand.
    const W = window.PantheonWeapon, gun = { name: 'Test', uniqueName: '/Lotus/Weapons/Test', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const bare = W.computeWeapon({ weapon: gun, mods: [], conditions: {} }), buffed = W.computeWeapon({ weapon: gun, mods: [], conditions: {}, extraSum: sum });
    return JSON.stringify(forPrimary.pieces) === '{"/S/Gladiator":3,"/S/Vigilante":2}' && forPrimary.from['/S/Vigilante'].map(x => x.name + x.n).join() === 'Excalibur1,Sweeper1' &&   // the Arch-gun is not part of a set
      forMelee.pieces['/S/Gladiator'] === 2 && forMelee.pieces['/S/Vigilante'] === 4 && whole.pieces['/S/Gladiator'] === 3 && whole.pieces['/S/Vigilante'] === 4 && Object.keys(L.setPieces([], 'primary').pieces).length === 0 &&
      buffs.map(b => b.ability + ':' + b.kind + ':' + b.amount + ':' + b.helminth).join() === 'Roar:damage:0.5:true,Haste Test:fireRate:0.25:false,Eclipse:damage:1:false' &&
      Math.abs(sum.finalDamage - 2) < 1e-9 && Math.abs(sum.fireRate - 0.25) < 1e-9 && Math.abs(oneOn.finalDamage - 0.5) < 1e-9 && !('fireRate' in oneOn) &&
      Object.keys(L.buffSum(buffs)).length === 0 && Object.keys(L.buffSum(null)).length === 0 &&
      Math.abs(buffed.perShot - bare.perShot * 3) < 1e-6 && Math.abs(buffed.fireRate - bare.fireRate * 1.25) < 1e-9;
  });

  T('step 4: a companion\'s weapon takes the mods of the kind of weapon it is, an Arch-melee the Arch-melee mods, and both are worked out with real numbers', () => {
    const W = window.PantheonWeapon, P = '/Lotus/Types/Sentinels/SentinelWeapons/';
    const gun = (name, path, more) => Object.assign({ name, uniqueName: path, productCategory: 'SentinelWeapons', sentinel: true, damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 2, magazineSize: 10, reloadTime: 2, multishot: 1, trigger: 'AUTO' }, more || {});
    const sweeper = gun('Sweeper', P + 'SentShotgun'), laser = gun('Burst Laser', P + 'BurstLaserPistol'), rifle = gun('Deth Machine Rifle', P + 'DethMachineRifle'), glaive = gun('Deconstructor', P + 'SentGlaiveWeapon', { trigger: '' }),
      hound = gun('Batoten', '/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetMeleeWeaponIP', { trigger: '' });
    const arch = { name: 'Veritux', uniqueName: '/Lotus/Weapons/Tenno/Archwing/Melee/Archsword/ArchSwordWeapon', productCategory: 'SpaceMelee', damagePerShot: [100, 200, 170], totalDamage: 470, criticalChance: 0.05, criticalMultiplier: 2, procChance: 0.1, fireRate: 0.8333 };
    const mod = (name, compat, stat) => ({ name, compatName: compat, uniqueName: '/M/' + name, levelStats: [{ stats: [stat] }] });
    const rifleMod = mod('Serration', 'Rifle', '+100% Damage'), shotgunMod = mod('Point Blank', 'Shotgun', '+100% Damage'), pistolMod = mod('Hornet Strike', 'Pistol', '+100% Damage'), meleeMod = mod('Pressure Point', 'Melee', '+100% Melee Damage'),
      archMod = mod('Cutting Edge', 'Archmelee', '+100% Melee Damage'), primaryMod = mod('Vigilante Offense', 'PRIMARY', '+1 Punch Through');
    const fits = (w, list) => [rifleMod, shotgunMod, pistolMod, meleeMod, archMod, primaryMod].filter(m => W.modFits(m, w)).map(m => m.name).join() === list;
    const bare = W.computeWeapon({ weapon: arch, mods: [], conditions: {} }), cut = W.computeWeapon({ weapon: arch, mods: [{ mod: archMod, rank: 0 }], conditions: {} });
    const sw = W.computeWeapon({ weapon: sweeper, mods: [{ mod: shotgunMod, rank: 0 }], conditions: {} }), sw0 = W.computeWeapon({ weapon: sweeper, mods: [], conditions: {} });
    return W.weaponClass(sweeper) === 'Shotgun' && W.weaponClass(laser) === 'Pistol' && W.weaponClass(rifle) === 'Rifle' && W.weaponClass(glaive) === 'Melee' && W.weaponClass(hound) === 'Melee' && W.weaponClass(arch) === 'Archmelee' &&
      fits(sweeper, 'Point Blank,Vigilante Offense') && fits(laser, 'Hornet Strike') && fits(rifle, 'Serration,Vigilante Offense') && fits(glaive, 'Pressure Point') && fits(arch, 'Cutting Edge') &&
      // (The game rounds each damage type to sixteenths of the base before the mods: 470 comes out as 484.6875.)
      bare.perShot > 400 && Math.abs(cut.perShot / bare.perShot - 2) < 1e-9 && Number.isFinite(bare.burstDps) && bare.burstDps > 0 && Math.abs(sw.perShot / sw0.perShot - 2) < 1e-9;
  });

  T('what is kept between visits comes back checked: ids and game paths only, anything else dropped', () => {
    const lo = L.lastUsed([run(NOW, [use('SUIT_SLOT', FRAME), use('LONG_GUN_SLOT', GUN)])], presets);
    const back = L.fromSaved(JSON.parse(JSON.stringify(L.toSaved(lo, { tab: 'vehicles', selected: 'primary' }))));
    const junk = L.fromSaved({ v: 1, source: 'evil', name: 5, presetId: '../x', tab: 'nope', selected: 'nope',
      slots: { frame: { itemId: '<script>', type: 'javascript:alert(1)' }, primary: { itemId: GUN, type: '/Lotus/../x', config: 99 }, melee: 'text', nonsense: { itemId: GUN } } });
    return back.tab === 'vehicles' && back.selected === 'primary' && back.loadout.source === 'last' && back.loadout.at === NOW && back.loadout.slots.frame.itemId === FRAME && back.loadout.slots.frame.config === 1 &&
      back.loadout.slots.primary.configFrom === 'Multipurpose' &&
      junk.tab === 'main' && junk.selected === '' && junk.loadout.source === '' && junk.loadout.name === '' && junk.loadout.presetId === '' && Object.keys(junk.loadout.slots).join() === 'primary' &&
      junk.loadout.slots.primary.type === '' && junk.loadout.slots.primary.config === null &&
      !L.filled(L.fromSaved(null).loadout) && !L.filled(L.fromSaved({ v: 2, slots: { frame: { itemId: FRAME } } }).loadout) && !L.filled(L.fromSaved('text').loadout);
  });
  window.PantheonTest('loadout picker (s53): by name unless another order is chosen, numbers by their value, capitals alike; a search reads the loadout\'s name and its Warframe', () => {
    const E = window.PantheonLoadout;
    const e = (name, frame, more) => Object.assign({ name, frame: frame ? { name: frame } : null, kind: 'preset', active: false }, more || {});
    const all = [e('10. Frost', 'Frost'), e('02. Ember', 'Ember', { active: true }), e('- Pilot', 'Titania'), e('multipurpose', 'Wisp'), e('01. Ash', 'Ash'), e('Zeta', null, { kind: 'own' })].map((x, i) => Object.assign(x, { order: i }));
    const names = (sort, q) => E.pickOrder(all, sort, q).map(x => x.name).join('|');
    return names('name') === '- Pilot|01. Ash|02. Ember|10. Frost|multipurpose|Zeta' && names() === names('name') && names('game') === '10. Frost|02. Ember|- Pilot|multipurpose|01. Ash|Zeta' &&
      names('on').indexOf('02. Ember|- Pilot') === 0 && names('frame') === '01. Ash|02. Ember|10. Frost|- Pilot|multipurpose|Zeta' &&
      names('name', 'titania') === '- Pilot' && names('name', 'FROST') === '10. Frost' && names('name', '0 e') === '02. Ember' && names('name', 'nothing') === '' &&
      E.PICK_SORTS[0].id === 'name' && all[0].name === '10. Frost';
  });
  // (s57) More critical buffs, each by how its wiki page says it adds (read 2026-12-03).
  T('Loadout: Cathode Grace adds crit chance beside the mods, Grave Spirit crit damage beside the mods, Electric Shield multiplies crit damage for guns only, Overdrive is final crit chance', () => {
    const L = window.PantheonLoadout, W = window.PantheonWeapon;
    const m = [{ name: 'Cathode Grace', parts: [{ part: 'Weapon buffs', unit: 'critical chance added', value: 0.5 }] }, { name: 'Grave Spirit', parts: [{ part: 'Weapon buffs', unit: 'critical damage added', value: 0.5 }] },
      { name: 'Electric Shield', parts: [{ part: 'Weapon buffs', unit: 'critical damage added', value: 1 }] }, { name: 'Overdrive', parts: [{ part: 'Weapon buffs', unit: 'critical chance added', value: 0.25 }] },
      { name: 'Unknown Crit', parts: [{ part: 'Weapon buffs', unit: 'critical damage added', value: 2 }] }];
    const on = L.abilityBuffs(m).map(b => Object.assign({ on: true }, b)), gunSum = L.buffSum(on), meleeSum = L.buffSum(on, { melee: true });
    const gun = { name: 'Test', uniqueName: '/Lotus/Weapons/Test', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', multishot: 1, magazineSize: 30, reloadTime: 2 };
    const bare = W.computeWeapon({ weapon: gun, mods: [], conditions: {} }), buffed = W.computeWeapon({ weapon: gun, mods: [], conditions: {}, extraSum: gunSum });
    // crit chance 0.2 x (1 + 0.5) + 0.25 = 0.55; crit multiplier 2 x (1 + 0.5) x 2 = 6.
    return on.length === 4 && gunSum.critChance === 0.5 && gunSum.critChanceFlat === 0.25 && gunSum.critDamage === 0.5 && gunSum.critDamageFinal === 1 && !('critDamageFinal' in meleeSum) &&
      Math.abs(buffed.critChance - 0.55) < 1e-9 && Math.abs(buffed.critMultiplier - 6) < 1e-9 && Math.abs(bare.critMultiplier - 2) < 1e-9;
  });
})(window.PantheonTest);
