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
  // ---- (2026-12-19) The Loadout tab's own helpers (app/js/hephaestus-loadout.js). That page file is not loaded on this
  // test page, so each pure helper is read from its source and run alone, with what it would take from the page given.
  const readApp = p => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + p, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const pageSrc = readApp('/js/hephaestus-loadout.js'), companionSrc = readApp('/js/hephaestus-companion.js');
  // The text of "function <name>(...) { ... }" or "async function ..." (strings skipped while counting braces).
  const fnText = (src, name) => {
    const plainAt = src.indexOf('\nfunction ' + name + '('), asyncAt = src.indexOf('\nasync function ' + name + '(');
    const at = (plainAt >= 0 ? plainAt : asyncAt) + 1;
    if (!at) return '';
    for (let i = src.indexOf('{', at), depth = 0, q = null; i < src.length; i++) {
      const ch = src[i];
      if (q) { if (ch === '\\') i++; else if (ch === q) q = null; continue; }
      if (ch === '\'' || ch === '"' || ch === '`') q = ch; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return src.slice(at, i + 1);
    }
    return '';
  };
  const pageFns = (names, deps) => { const d = deps || {}; return new Function(...Object.keys(d), names.map(n => fnText(pageSrc, n)).join('\n') + '\nreturn {' + names.join(',') + '};')(...Object.values(d)); };

  T('a loadout read from an Overframe link: its save step names the slot builds a Pantheon loadout does not keep, and offers to save each as a build of its own', () => {
    const F = pageFns(['forgeLoadoutLinkBuilds', 'forgeLoadoutLinkBuildToSave']);
    const lo = { name: 'From Overframe', slots: {
      frame: { itemId: '', type: '/Lotus/F/Made', build: { frame: '/Lotus/F/Made', mods: [{ id: '/Lotus/M/A', rank: 3 }, null] } },
      primary: { itemId: '', type: '/Lotus/W/Gun', build: { name: '', weapon: '/Lotus/W/Gun', mods: [{ id: '/Lotus/M/B', rank: 5 }, { id: '/Lotus/M/C', rank: 1 }, null] } },
      companion: { itemId: '', type: '/Lotus/C/Pet', build: { kind: 'companion', item: '/Lotus/C/Pet', mods: new Array(10).fill(null).map((x, i) => (i < 2 ? { id: '/Lotus/M/P' + i, rank: 1 } : null)), polarities: { mods: ['AP_PRECEPT', '', 'AP_ATTACK'] } } },
      melee: { itemId: 'abc', type: '/Lotus/W/Sword', config: 0 } } };
    const list = F.forgeLoadoutLinkBuilds(lo, L.SLOT_LABEL), by = s => list.find(x => x.slot === s);
    const gun = F.forgeLoadoutLinkBuildToSave(by('primary'), lo.name, 'newid0001'), pet = F.forgeLoadoutLinkBuildToSave(by('companion'), lo.name, 'newid0002');
    const row = fnText(pageSrc, 'forgeLoadoutSaveRow'), save = fnText(pageSrc, 'forgeLoadoutSaveOwn');
    return list.length === 3 && by('frame').kind === 'F' && by('frame').save === '/api/framebuilds/save' && by('primary').kind === 'W' && by('primary').save === '/api/builds/save' && by('primary').mods === 2 &&
      by('companion').kind === 'G' && by('companion').save === '/api/gearbuilds/save' && by('primary').label === L.SLOT_LABEL.primary && !by('melee') &&
      gun.id === 'newid0001' && gun.name === 'From Overframe · ' + L.SLOT_LABEL.primary && gun.mods.length === 3 && /Overframe/.test(gun.notes) && lo.slots.primary.build.name === '' &&
      Array.isArray(pet.polarities) && pet.polarities.length === 10 && pet.polarities[0] === 'AP_PRECEPT' && pet.polarities[2] === 'AP_ATTACK' && !('notes' in pet) &&
      F.forgeLoadoutLinkBuilds({ slots: {} }).length === 0 && F.forgeLoadoutLinkBuilds(null).length === 0 &&
      /forgeLoadoutLinkBuilds\(/.test(row) && /data-lo-save-link-builds/.test(row) && /does not keep its mods/.test(row) && /forgeLoadoutLinkBuilds\(/.test(save) && /not in it/.test(save);
  });

  T('the Loadout tab\'s "satisfies" check counts the exalted weapons: DE\'s SpecialItems record, else one PantheonAbilities.associated gives with a record', () => {
    const blade = { name: 'Made Blade', uniqueName: '/Lotus/Powersuits/Made/MadeBlade', productCategory: 'SpecialItems', damagePerShot: [0, 0, 100], totalDamage: 100, criticalChance: 0.3, procChance: 0.1 };
    const rec = { name: 'Made Hound Gun', uniqueName: '/Lotus/Powersuits/Made/HoundGun', productCategory: 'SpecialItems', trigger: 'AUTO', damagePerShot: [10], totalDamage: 10 };
    const A = { associated: (t, f) => (f && f.name === 'Made' ? [{ kind: 'weapon', id: rec.uniqueName, name: 'Made Hound Gun', record: rec }, { kind: 'weapon', id: '/Lotus/Powersuits/Made/NoRecord', name: 'X' }] : []) };
    const F = pageFns(['forgeLoadoutSpecialRecord']), frame = { id: '/Lotus/Powersuits/Made/Made', name: 'Made' };
    const got = F.forgeLoadoutSpecialRecord(blade.uniqueName, frame, {}, [blade], A), viaWiki = F.forgeLoadoutSpecialRecord(rec.uniqueName, frame, {}, [blade], A);
    const d = window.PantheonNeeds.describe({ whole: true, items: [{ slot: 'exalted', name: got.name, weapon: got, fitted: [] }, { slot: 'exalted2', name: viaWiki.name, weapon: viaWiki, fitted: [] }] });
    const item = fnText(pageSrc, 'forgeLoadoutGearItem');
    return got === blade && viaWiki === rec && F.forgeLoadoutSpecialRecord('/Lotus/Powersuits/Made/NoRecord', frame, {}, [blade], A) === null && F.forgeLoadoutSpecialRecord('', frame, {}, [blade], A) === null &&
      F.forgeLoadoutSpecialRecord(rec.uniqueName, null, {}, [blade], A) === null && d.list.length === 2 && d.list.every(x => x.exalted) && d.list[0].melee && d.list[1].gun &&
      /EXALTED\.includes\(slot\)/.test(item) && /forgeLoadoutSpecialRecord\(/.test(item) && /weapon: weaponRec/.test(item);
  });

  T('the Loadout card names what the account leaves with an internal name: the wiki\'s Warframe table (a second body), what goes with the Warframe, DE\'s list, else the words spaced', () => {
    const F = pageFns(['forgeLoadoutInternalName', 'forgeLoadoutSpaced', 'forgeLoadoutWikiName']);
    const table = { frames: { Made: { id: '/Lotus/Powersuits/Made/Made' }, 'Made\'s Shadow': { id: '/Lotus/Powersuits/Made/Shade', partOf: 'Made' } }, abilities: {} };
    const exported = [{ name: 'Made Claws', uniqueName: '/Lotus/Powersuits/Made/MadeClaws', productCategory: 'SpecialItems' }, { name: 'Other Gun', uniqueName: '/Lotus/W/OtherGun' }];
    const frame = { id: '/Lotus/Powersuits/Made/Made', name: 'Made' }, A = window.PantheonAbilities;
    const thing = fnText(pageSrc, 'forgeLoadoutThing');
    return F.forgeLoadoutInternalName('Shade', '/Lotus/Powersuits/Made/Shade') && F.forgeLoadoutInternalName('MadeHoundWeapon', '/Lotus/Powersuits/Made/MadeHoundWeapon') && !F.forgeLoadoutInternalName('Braton', '/Lotus/Weapons/Tenno/Rifle/Rifle') && !F.forgeLoadoutInternalName('', '/x') &&
      F.forgeLoadoutWikiName('/Lotus/Powersuits/Made/Shade', frame, table, exported, A) === 'Made\'s Shadow' && F.forgeLoadoutWikiName('/Lotus/Powersuits/Made/MadeClaws', frame, table, exported, A) === 'Made Claws' &&
      F.forgeLoadoutWikiName('/Lotus/W/OtherGun', null, table, exported, A) === 'Other Gun' && F.forgeLoadoutWikiName('/Lotus/Powersuits/Made/MadeHoundWeapon', frame, table, exported, A) === '' &&
      F.forgeLoadoutSpaced('MadeHoundWeapon') === 'Made Hound Weapon' && F.forgeLoadoutWikiName('', frame, table, exported, A) === '' &&
      /forgeLoadoutInternalName\(n, type\)/.test(thing) && /forgeLoadoutWikiName\(/.test(thing) && /forgeLoadoutSpaced\(n\)/.test(thing);
  });

  T('the Loadout tab opens your MOA or Hound on the Companion tab as yours (benchId), with its parts and Forma; the Companion tab keeps and saves slot polarities', () => {
    const open = fnText(pageSrc, 'forgeLoadoutOpen'), side = fnText(pageSrc, 'forgeLoadoutSide');
    return /PantheonCompanion\.benchId\(\{ type: thing\.type, picture: thing\.picture \}\)/.test(open) && /c\.uniqueName === compId/.test(open) && /\{ own: thing\.own, polarities: thing\.s\.build \? thing\.s\.build\.polarities : null \}/.test(open) &&
      /PantheonCompanion\.benchId\(/.test(side) && /sources: \/\^\(Sentinels\|KubrowPets\|MoaPets\)\$\//.test(companionSrc) && /C\(\)\.partsFrom\(gear\(\), c, own\.parts\)/.test(companionSrc) &&
      /C\(\)\.slotsFromAccount\(c, own\.polarity\)/.test(companionSrc) && /polarities: C\(\)\.heldPolarities\(state\.pols, C\(\)\.slotsOf\(c\)\)/.test(companionSrc) && /C\(\)\.fitSlots\(c, slots, state\.pols/.test(companionSrc) &&
      /pols: C\(\)\.heldPolarities\(b\.polarities/.test(companionSrc) && /C\(\)\.keepWeaponBuild\(old, weaponBuildSaved\(/.test(companionSrc) && /C\(\)\.withMissingPrecepts\(idx\.mods\)/.test(companionSrc) && /!C\(\)\.isVenari\(c\)/.test(companionSrc);
  });
  // (2026-12-28) "Loadouts don't include the Warframe's exalted items."
  const typeOf = own => s => (s.itemId ? own[s.itemId] || '' : s.type);
  T('what the Warframe brings is added when the loadout names none of it, on the config that goes with the Warframe\'s, and worked out afresh until chosen by hand', () => {
    const X = '/Lotus/Powersuits/Made/Blade', Y = '/Lotus/Powersuits/Made/Pet', own = { [BLADE]: X, [GUN2]: Y }, blade = { id: X, own: { id: BLADE, builds: [{ config: 0 }, { config: 1 }] } }, pet = { id: Y, own: { id: GUN2, builds: [{ config: 2 }] } };
    const bare = [{ id: id('e'), name: 'None', items: { frame: FRAME }, configs: { frame: 1 } }], lo = L.fromPreset(bare[0], null), got = L.withCarried(lo, [blade, pet], bare, typeOf(own)), again = L.withCarried(got, [blade, pet], bare, typeOf(own));
    const said = L.withCarried(lo, [blade], presets, typeOf(own)).slots.exalted, turned = L.withCarried(Object.assign({}, got, { slots: Object.assign({}, got.slots, { frame: Object.assign({}, got.slots.frame, { config: 0 }) }) }), [blade], bare, typeOf(own));
    const hand = Object.assign({}, got, { slots: Object.assign({}, got.slots, { exalted: Object.assign({}, got.slots.exalted, { config: 0, comes: false }) }) }), kept = L.fromSaved(JSON.parse(JSON.stringify(L.toSaved(got, {})))).loadout;
    return !lo.slots.exalted && got.slots.exalted.itemId === BLADE && got.slots.exalted.config === 1 && got.slots.exalted2.itemId === GUN2 && got.slots.exalted2.config === 2 && again === got
      && said.config === 0 && said.configFrom === 'Multipurpose' && turned.slots.exalted.config === 0 && !turned.slots.exalted2 && L.withCarried(hand, [blade, pet], bare, typeOf(own)).slots.exalted.config === 0
      && kept.slots.exalted.comes === true && L.withCarried(kept, [], bare, typeOf(own)).slots.exalted === undefined;
  });
  T('what an in-game loadout names stays as it is; a Warframe you don\'t own brings its items bare or with its build\'s mods; an item that cannot be told keeps its place', () => {
    const X = '/Lotus/Powersuits/Made/Blade', Y = '/Lotus/Powersuits/Made/Pet', own = { [BLADE]: X }, named = L.fromPreset(presets[0], null), theirs = L.put(L.empty(), 'frame', { type: '/Lotus/Powersuits/Made/Made' });
    const both = L.withCarried(named, [{ id: X, own: { id: BLADE, builds: [{ config: 1 }] } }, { id: Y }], presets, typeOf(own)), b = { weapon: Y, mods: [] }, bare = L.withCarried(theirs, [{ id: X, own: null }, { id: Y, build: b }], presets, typeOf(own));
    return L.withCarried(named, [{ id: X }], presets, typeOf(own)) === named && both.slots.exalted === named.slots.exalted && both.slots.exalted2.type === Y && L.withCarried(named, [{ id: X }], presets, () => '') === named
      && bare.slots.exalted.type === X && bare.slots.exalted.itemId === '' && bare.slots.exalted.config === null && !bare.slots.exalted.build && bare.slots.exalted2.build === b && !L.put(bare, 'frame', { type: '/Lotus/Other' }).slots.exalted
      && L.withCarried(L.empty(), [{ id: X }], [], typeOf({})).slots.exalted === undefined && L.withCarried(null, [], [], null) === null;
  });
  // (2026-12-25) Brysko's Corecracker, Laika and her weapon opened blank from a loadout: which of their configs goes on.
  T('a carried item opens with the config its Warframe config\'s in-game loadout uses, the one you have on first', () => {
    const P = (name, active, frame, exalted, blade) => ({ name, active, items: { frame: FRAME, exalted: GUN2, exalted2: BLADE }, configs: { frame, exalted, exalted2: blade } });
    const all = [P('One', false, 1, 2, 0), P('Two', true, 1, 1, 0), P('Three', false, 0, 0, 2), null, { name: 'No items' }];
    const at = (frame, config, item) => { const r = L.carriedConfig(all, frame, config, item); return r ? r.name + r.config : ''; };
    return at(FRAME, 1, GUN2) === 'Two1' && at(FRAME, 0, BLADE) === 'Three2' && at(FRAME.toUpperCase(), null, BLADE) === 'Two0' && at(FRAME, 2, GUN2) === '' &&
      at(FRAME2, 1, GUN2) === '' && at(FRAME, 1, SWORD) === '' && at('', 1, '') === '' && L.carriedConfig(null, FRAME, 1, GUN2) === null;
  });
  T('your copy opens with the config an in-game loadout has it on, else its first with mods', () => {
    const own = (item, ...configs) => ({ id: item, builds: configs.map(config => ({ config })) }), n = o => { const c = L.usedConfig(all, o); return c ? c.config : null; };
    const all = [{ name: 'Old', active: false, items: { primary: GUN }, configs: { primary: 0 } }, { name: 'On', active: true, items: { primary: GUN, melee: SWORD }, configs: { primary: 2, melee: 1 }, more: { items: { companion: BLADE }, configs: { companion: 1 } } }];
    return n(own(GUN, 0, 1, 2)) === 2 && n(own(GUN, 0, 1)) === 0 && n(own(SWORD, 0)) === 0 && n(own(BLADE, 0, 1)) === 1 && n(own(PISTOL, 1, 2)) === 1 && n(own(PISTOL)) === null && n(null) === null && n(own('', 1)) === 1;
  });
})(window.PantheonTest);
// (2026-12-19, later) The bench's own wiring in app/js/hephaestus.js, read from its source and run alone like the
// Loadout tab's helpers above: an exalted weapon's Exilus and stance Forma, Venari's claws, the precepts DE's export
// leaves out, and your MOA or Hound found by its head part.
(function (T) {
  const readApp = p => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + p, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const src = readApp('/js/hephaestus.js');
  const fnText = name => {
    const at = src.indexOf('\nfunction ' + name + '(') + 1;
    if (!at) return '';
    for (let i = src.indexOf('{', at), depth = 0, q = null; i < src.length; i++) {
      const ch = src[i];
      if (q) { if (ch === '\\') i++; else if (ch === q) q = null; continue; }
      if (ch === '\'' || ch === '"' || ch === '`') q = ch; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return src.slice(at, i + 1);
    }
    return '';
  };
  const run = (name, deps) => new Function(...Object.keys(deps), fnText(name) + '\nreturn ' + name + ';')(...Object.values(deps));
  T('Hephaestus wiring: an exalted weapon\'s Exilus and stance Forma are read as the weapon it is; Venari\'s claws are among the beasts\' claws; the missing precepts are in the mod index; a MOA or Hound is found by its head', () => {
    const owned = {};
    const slots = run('weaponSlotPolarities', { savedSlotPolarities: () => null, FORGE_SLOTS: 8, forgeOwnSlots: () => ({ mods: [] }), account: { arsenal: [] }, forgeOwnedFor: w => owned[w.uniqueName] || null });
    const pols = list => list.map(([Slot, Value]) => ({ Slot, Value }));
    owned['/X/Blade'] = { source: 'SpecialItems', polarity: pols([[0, 'AP_ATTACK'], [8, 'AP_DEFENSE'], [9, 'AP_TACTIC']]) };
    owned['/X/Lash'] = { source: 'SpecialItems', polarity: pols([[8, 'AP_TACTIC']]) };
    owned['/X/Gun'] = { source: 'SpecialItems', polarity: pols([[8, 'AP_TACTIC']]) };
    owned['/X/Rifle'] = { source: 'LongGuns', polarity: pols([[8, 'AP_TACTIC']]) };
    const blade = slots({ uniqueName: '/X/Blade', name: 'Exalted Blade', productCategory: 'Melee' }, new Array(8).fill(null));
    const lash = slots({ uniqueName: '/X/Lash', name: 'Shattered Lash', productCategory: 'Melee' }, new Array(8).fill(null));
    const gun = slots({ uniqueName: '/X/Gun', name: 'Regulators', productCategory: 'Pistols' }, new Array(8).fill(null));
    const rifle = slots({ uniqueName: '/X/Rifle', name: 'Braton', productCategory: 'LongGuns' }, new Array(8).fill(null));
    const ok1 = blade.mods[7] === 'AP_ATTACK' && blade.stance === 'AP_DEFENSE' && blade.exilus === 'AP_TACTIC' && blade.from === 'account' &&
      lash.exilus === 'AP_TACTIC' && lash.stance === '' && gun.exilus === 'AP_TACTIC' && rifle.exilus === 'AP_TACTIC';
    const sentinels = [{ name: 'Venari', uniqueName: '/Lotus/Powersuits/Khora/Kavat/KhoraKavatPowerSuit', productCategory: 'SpecialItems' },
      { name: 'Laika', uniqueName: '/Lotus/Powersuits/Brysko/Hound/BryskoHoundSuit', productCategory: 'SpecialItems' },
      { name: 'Made Kavat', uniqueName: '/Lotus/Types/Game/CatbrowPet/Made', productCategory: 'KubrowPets' }];
    const claws = run('forgeClawsWeapons', { forgeList: () => sentinels, wiki: { gear: { companions: { '/Lotus/Types/Game/CatbrowPet/Made': { attacks: [{ name: 'Claws', damage: { Slash: 10 } }] } } } } })();
    const noWiki = run('forgeClawsWeapons', { forgeList: () => sentinels, wiki: null })();
    const ok2 = claws.map(r => r.uniqueName).join() === '/Lotus/Powersuits/Khora/Kavat/KhoraKavatPowerSuit#claws,/Lotus/Types/Game/CatbrowPet/Made#claws' &&
      claws[0].totalDamage === 40 && claws[1].totalDamage === 10 && noWiki.map(r => r.name).join() === 'Venari claws';
    const ok3 = /PantheonCompanion\.withMissingPrecepts\(mods\)/.test(src.slice(src.indexOf('\nfunction buildForgeIndex('), src.indexOf('\nfunction forgeModularWeapon('))) && /companionForgeList\(\)\.find\(z => z\.uniqueName === x\.benchId\)/.test(src) && /one\.benchId = PantheonCompanion\.benchId\(item\)/.test(src) &&
      !/companionForgeList\(\)\.find\(x => x\.uniqueName === item\.type\)/.test(src);
    return ok1 && ok2 && ok3;
  });
})(window.PantheonTest);
(function (T) {
  // (2026-12-19) Slot polarities: the page, Overframe links and the helper keep one list (tests/fixtures/polarities.js,
  // which the helper's own test reads too). Omni (AP_ANY) is kept; AP_UNIVERSAL, AP_FUSION and unknown names become
  // none for that slot alone, never the whole build.
  const C = window.PantheonPolarityCases, Lo = window.PantheonLoadout, O = window.PantheonOverframe;
  T('polarities (2026-12-19): the page keeps the shared list and turns every shared case into what the helper keeps', () =>
    Lo.POLARITIES.join() === C.kept.join() && C.cases.every(([sent, kept]) => Lo.cleanPol(sent) === kept) && O.POLARITY.join() === C.overframe.join() &&
    O.POLARITY.every(p => p === '' || Lo.POLARITIES.indexOf(p) >= 0) && C.kept.every(p => O.POLARITY.indexOf(p) > 0));
  T('polarities (2026-12-19): a build with AP_FUSION or an unknown name in one slot keeps the build and its other polarities, Omni included', () => {
    const b = Lo.cleanBuild({ name: 'Made up', frame: '/Lotus/Powersuits/MadeUp/MadeUpFrame', mods: [],
      polarities: { mods: ['AP_FUSION', 'AP_ANY', 'AP_UNIVERSAL', 'AP_NOPE', 'AP_UMBRA', '', 'AP_ATTACK', 'AP_WARD'], aura: 'AP_ANY', exilus: 'AP_FUSION' } });
    return !!b && b.polarities.mods.join() === ',AP_ANY,,,AP_UMBRA,,AP_ATTACK,AP_WARD' && b.polarities.aura === 'AP_ANY' && b.polarities.exilus === '';
  });
  T('polarities (2026-12-19): an Overframe link\'s 9 is Omni and its 6 (Fusion) is none; Omni goes back as 9 and an aura with none as 0', () => {
    const tbl = O.table({ prefix: '/Lotus/', ids: [[1, 'Powersuits/MadeUp/MadeUpFrame']] });
    const ctx = { kindOf: p => (/Powersuits/.test(p) ? 'F' : null), nameOf: () => 'Made up', newId: 'x2' };
    const raw = [1, 1, 30, 1, [[0, 0, 9], [0, 0, 6], [0, 0, 1], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 6], [0, 0, 9], [0, 0, 0], [0, 0, 0]]];
    const link = 'https://overframe.gg/build/new/1/x/?bs=' + btoa(JSON.stringify(raw));
    const b = O.toBuild(O.parseLink(link), tbl, ctx).build;
    const none = Object.assign({}, b, { polarities: Object.assign({}, b.polarities, { aura: '' }) });
    const back = s => JSON.parse(atob(decodeURIComponent(s.url.split('?bs=')[1])))[4];
    const out = O.toLink('F', b, tbl, null, { slug: 'x' }), out2 = O.toLink('F', none, tbl, null, { slug: 'x' });
    return b.polarities.mods[7] === 'AP_ANY' && b.polarities.mods[6] === '' && b.polarities.mods[5] === 'AP_ATTACK' && b.polarities.aura === '' && b.polarities.exilus === 'AP_ANY' &&
      back(out)[0][2] === 9 && back(out)[1][2] === 0 && back(out)[9][2] === 9 && back(out2)[8][2] === 0;
  });
})(window.PantheonTest);

// (2026-12-28) What one part of a loadout adds to another item (app/js/engine/loadout-adds.js), and which set mods count.
(function (T0) {
  const T = (name, fn) => T0('loadout adds: ' + name, fn), P = window.PantheonLoadoutAdds, L = window.PantheonLoadout;
  const mode = (crit, hit, heavy, types) => ({ stats: [{ key: 'critChance', label: 'Critical chance', unit: '%', value: crit, full: crit * 2 }],
    attacks: [{ name: 'Normal attack', own: [], types: types || [{ type: 'Slash', value: hit, full: hit }], total: hit, totalFull: hit }, { name: 'Heavy attack', own: [], types: [], total: heavy, totalFull: heavy * 12 }] });
  T('a part that raises every attack alike is one line, with what it gives in the arsenal and with every condition met', () => {
    const now = P.rowsOfMode(mode(20, 150, 750)), less = P.rowsOfMode(mode(10, 100, 500)), all = P.changes(now, less), f = P.fold(all, now), by = k => f.find(c => c.key === k);
    return all.length === 3 && f.length === 2 && by('critChance').arsenal === 10 && by('critChance').allOn === 20 && by('0|total').arsenal === 50 && by('0|total').every === 'every' && !by('1|total');
  });
  T('an attack that gains by another share keeps its line; what is the same is left out; a taken away part can also cost something', () => {
    const now = P.rowsOfMode(mode(20, 150, 1000)), less = P.rowsOfMode(mode(20, 100, 1200)), f = P.fold(P.changes(now, less), now);
    return f.map(c => c.key + ' ' + c.arsenal).join() === '0|total 50,1|total -200' && P.changes(now, now).length === 0;
  });
  T('a damage type is listed only when the part brings it', () => {
    const now = P.rowsOfMode(mode(20, 150, 750, [{ type: 'Slash', value: 100, full: 100 }, { type: 'Heat', value: 50, full: 50 }])), less = P.rowsOfMode(mode(20, 100, 500, [{ type: 'Slash', value: 90, full: 90 }]));
    const t = P.changes(now, less).filter(c => c.type);
    return t.length === 1 && t[0].type === 'Heat' && t[0].arsenal === 50;
  });
  T('a loadout with one part left out is a new one, and the one given stays as it was', () => {
    const cfg = { mods: [{ type: '/a', rank: 3 }, null, { type: '/b', rank: 1 }, { type: '/r', riven: 'x' }], aura: { type: '/c', rank: 5 }, arcanes: [{ type: '/d', rank: 5 }, { type: '/e', rank: 2 }], extra: [] };
    const lo = { slots: { frame: { type: '/f', config: 0 }, melee: { type: '/m' } } }, was = JSON.stringify([lo, cfg]), parts = P.partsOf('frame', cfg);
    const cut = parts.map(p => P.without(lo, cfg, p).slots.frame.over), sh = P.without(lo, cfg, { slot: 'frame', where: 'shards', at: 1 }, [{ colour: 'Azure' }, { colour: 'Amber' }]).slots.frame;
    return parts.map(p => p.type).join() === '/c,/a,/b,/d,/e' && cut[0].aura === null && cut[2].mods[2] === null && cut[2].mods[0].type === '/a' && cut[3].arcanes.map(a => a.type).join() === '/e' &&
      sh.shards[0].colour === 'Azure' && sh.shards[1] === null && JSON.stringify([lo, cfg]) === was;
  });
  T('set mods: an exalted weapon counts the Warframe\'s and the companion\'s, not the regular weapons\', nor they its (Update 38.5)', () => {
    const gear = [{ slot: 'frame', sets: ['S'] }, { slot: 'melee', sets: ['S', 'S', 'S'] }, { slot: 'exalted', sets: ['S'] }, { slot: 'companion', sets: ['S'] }], n = own => L.setPieces(gear, own).pieces.S;
    return n('exalted') === 2 && n('melee') === 2 && n('primary') === 5 && n(null) === 6;
  });
})(window.PantheonTest);
