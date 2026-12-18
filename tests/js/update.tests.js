// The trial with a made-up "future update" (session s54): game data holding the kinds of thing an update brings (a
// damage type Pantheon has no name for, Tau mods, a new kind of weapon and of mod, a new place, faction and mission
// type, reworded abilities) run through the engine, to see that nothing breaks, nothing is dropped without a word,
// and that app/js/engine/update.js and app/js/engine/damage.js say what is new. Every item here is made up; the Tau
// numbers follow Update 45's notes, and what the notes leave out stays an estimate (PantheonDamage.TAU_RULE).
'use strict';

(function (T) {
  const W = window.PantheonWeapon, D = window.PantheonDamage, U = window.PantheonUpdate, G = window.PantheonGameData;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  const mod = (name, stats, more) => Object.assign({ name, uniqueName: '/M/' + name.replace(/\W/g, ''), type: 'PRIMARY', compatName: 'Rifle', levelStats: [{ stats }] }, more || {});
  const pad = (list, n) => list.concat(new Array(Math.max(0, n - list.length)).fill(0));
  const gun = (more) => Object.assign({ name: 'Testgun', uniqueName: '/T/Gun', productCategory: 'LongGuns', damagePerShot: pad([16, 8, 8], 20), totalDamage: 32,
    criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.2, fireRate: 5, magazineSize: 30, reloadTime: 2, multishot: 1 }, more || {});
  const fit = (weapon, mods) => ({ weapon, mods: pad(mods.map(m => ({ mod: m, rank: 0 })), 8).map(x => x || null), conditions: {} });

  const sensate = mod('Sensate Rounds', ['+90% <DT_SENTIENT_COLOR>Tau']);
  const rupture = mod('Rupture', ['+90% <DT_IMPACT_COLOR>Impact']);
  const piercing = mod('Piercing Hit', ['+90% <DT_PUNCTURE_COLOR>Puncture']);
  const sawtooth = mod('Sawtooth Clip', ['+90% <DT_SLASH_COLOR>Slash']);
  const hellfire = mod('Hellfire', ['+90% <DT_FIRE_COLOR>Heat']);
  const cryo = mod('Cryo Rounds', ['+90% <DT_FREEZE_COLOR>Cold']);
  const serration = mod('Serration', ['+165% Damage']);

  // ---------- The one list of damage types ----------
  T('damage: every engine list of DE\'s damage slots is the one in damage.js', () => W.TYPES === D.SLOTS && D.SLOTS.length === 20 && D.SLOTS[14] === 'Tau' && D.SLOTS[0] === 'Impact');
  T('damage: a slot past the named ones keeps a name of its own, counted from 1', () => D.slotType(20) === 'Unknown damage 21' && D.slotType(3) === 'Heat' && D.isUnknown('Unknown damage 21') && !D.isUnknown('Heat'));
  T('damage: unknownSlots lists only slots past the named ones that hold damage', () => {
    const u = D.unknownSlots(pad([1, 2, 3], 20).concat([0, 7, 0]));
    return u.length === 1 && u[0].index === 21 && u[0].type === 'Unknown damage 22' && u[0].value === 7 && D.unknownSlots([1, 2, 3]).length === 0 && D.unknownSlots(null).length === 0;
  });
  T('damage: Tau\'s combinations are in the named types, each with plain words', () =>
    ['Bind', 'Marrow', 'Rend'].every(t => D.NAMED.includes(t) && D.isKnown(t) && D.STATUS_WORDS[t].text.length > 20));
  // (s59) Update 45's notes (warframe.com/en/patch-notes/pc/45-0-0, read 2026-12-11): Bind 5 m +1 m a stack, 10 stacks;
  // Marrow 15%, 8 stacks, 80% at most across all enemies; Rend 20% Health and 5% Energy orb a stack, 10 stacks.
  T('damage (Tau notes): Bind and Rend are exact as the notes give them, with their stack limits', () =>
    D.STATUS_WORDS.Bind.estimate === false && /5 m/.test(D.STATUS_WORDS.Bind.text) && /1 m more for each stack/.test(D.STATUS_WORDS.Bind.text) && /up to 10 stacks/.test(D.STATUS_WORDS.Bind.text) &&
    D.STATUS_WORDS.Rend.estimate === false && /20%/.test(D.STATUS_WORDS.Rend.text) && /5%/.test(D.STATUS_WORDS.Rend.text) && /up to 10 stacks/.test(D.STATUS_WORDS.Rend.text) &&
    !D.STATUS_WORDS.Bind.missing && !D.STATUS_WORDS.Rend.missing && D.STATUS_WORDS.Tau.estimate === false);
  T('damage (Tau notes): Marrow takes the notes\' 15%, 8 stacks and 80% cap, and stays an estimate that says what is missing (each stack\'s growth)', () => {
    const m = D.STATUS_WORDS.Marrow;
    return m.estimate === true && /15%/.test(m.text) && /up to 8 stacks/.test(m.text) && /80% at most across all enemies/.test(m.text) && /each stack after the first/.test(m.missing);
  });
  T('damage (Tau notes): the combination rules from the notes and the ones still assumed are told apart', () =>
    // (Wave E round 4: the wiki's Tau page settled merge, the pick and a weapon's own Tau; one case is still assumed.)
    D.TAU_RULE.needsMods === true && D.TAU_RULE.needsBasePhysical === true && D.TAU_RULE.estimate === false &&
    D.TAU_RULE.assumed.join() === 'pick after' && /45-0-0/.test(D.TAU_RULE.source) && /Tau, Bind and Marrow/.test(D.TAU_RULE.source) && D.TAU_RULE.missing.length > 40);
  T('damage (Tau notes): no combination on a weapon with no physical damage of its own', () =>
    D.tauCombination(['Impact'], false) === null && D.tauCombination(['Impact'], true).type === 'Bind' && D.tauCombination(['Impact']).type === 'Bind');
  T('damage: the Tau combination follows the earliest physical mod', () => {
    const a = D.tauCombination(['Puncture', 'Slash']), b = D.tauCombination([]);
    return a.type === 'Marrow' && a.from === 'Puncture' && a.others.join() === 'Rend' && b === null;
  });

  // ---------- A weapon with a damage type Pantheon has no name for ----------
  const strange = gun({ name: 'Strange Gun', uniqueName: '/T/Strange', damagePerShot: pad([16, 8, 8], 20).concat([32, 0, 0]), totalDamage: 64 });
  T('future weapon: damage in an unnamed slot is counted, under its own name, and the result says so', () => {
    const r = W.computeWeapon(fit(strange, []));
    return near(r.perShot, 64) && near(r.perType['Unknown damage 21'], 32) && !('undefined' in r.perType) && r.unknownTypes.join() === 'Unknown damage 21' &&
      r.notModelled.some(x => /damage type the game added/.test(x)) && near(r.statusWeights['Unknown damage 21'], 0.5);
  });
  T('future weapon: mods raise the unnamed damage like the rest (Serration)', () => {
    const r = W.computeWeapon(fit(strange, [serration]));
    return near(r.perType['Unknown damage 21'], 32 * 2.65) && near(r.perShot, 64 * 2.65);
  });
  T('future weapon: against an enemy the unnamed damage has no weakness and no bypass, and nothing is NaN', () => {
    const r = W.computeWeapon(fit(strange, []));
    const v = W.versusTarget(r, { faction: 'Grineer', health: 1000, shield: 0, armor: 0 }, { Types: { Impact: { Positives: ['Grineer'] } } }, 0);
    // Impact 16 x 1.5 + Puncture 8 + Slash 8 + the unnamed 32 = 72 a shot to health.
    return Number.isFinite(v.ttk) && near(v.healthDps, 72 * r.multishot * r.avgCrit * r.fireRate);
  });
  T('future weapon: the fight with status effects runs with a status type it has no rule for', () => {
    if (!window.PantheonStatus) return true;
    const r = W.computeWeapon(fit(strange, []));
    const s = window.PantheonStatus.simulate([r], { faction: 'Grineer', health: 5000, shield: 0, armor: 0 }, { Types: {} }, W.typeMultiplier, { seconds: 20 });
    return Number.isFinite(s.total) && s.total > 0 && s.procsPerSecond['Unknown damage 21'] > 0 && Number.isFinite(s.seconds);
  });
  T('future weapon: a launcher split into two attacks keeps the unnamed damage on its first attack', () => {
    const A = window.PantheonAttacks;
    if (!A) return true;
    const split = A.splitAttacks(strange, { attacks: [{ name: 'Hit', index: 1, damage: { Impact: 16 } }, { name: 'Blast', index: 2, parent: 1, damage: { Puncture: 8, Slash: 8 } }] });
    if (!split) return false;
    const atk = split.modes[0].attacks;
    return near(atk[0].weapon.damagePerShot[20], 32) && near(atk[1].weapon.damagePerShot[20], 0) && near(atk[0].weapon.totalDamage + atk[1].weapon.totalDamage, 64);
  });
  T('future weapon: a short damage list and a missing one still work', () =>
    near(W.computeWeapon(fit(gun({ damagePerShot: [13, 104, 13], totalDamage: 130 }), [])).perShot, 130) && W.computeWeapon(fit(gun({ damagePerShot: undefined, totalDamage: 0 }), [])).perShot === 0);

  // ---------- Reading the new mods ----------
  T('Tau mod: "+90% Tau" is read as an element, whatever colour tag DE gives it', () =>
    ['+90% <DT_SENTIENT_COLOR>Tau', '+90% <DT_TAU_COLOR>Tau', '+90% Tau'].every(s => { const e = W.parseStatLine(s); return e && e.stat === 'element' && e.type === 'Tau' && near(e.value, 0.9); }));
  T('new damage type in mod text: a colour tag the reader does not know is reported, never guessed', () => {
    const fx = W.modEffects(mod('Odd Rounds', ['+90% <DT_NEWTHING_COLOR>Newthing']), 0);
    return fx.always.length === 0 && fx.unknown.length === 1 && W.auditMod(mod('Odd Rounds', ['+90% <DT_NEWTHING_COLOR>Newthing']), 'mod').verdict === 'not counted';
  });
  T('Tau mod alone: Tau damage as a share of the base, no combination', () => {
    const r = W.computeWeapon(fit(gun(), [sensate]));
    return near(r.perType.Tau, W.quantize(32 * 0.9, 32)) && r.tauCombo === null && !r.perType.Bind && W.auditMod(sensate, 'mod').verdict === 'counted';
  });
  T('Tau with a physical mod (estimate): Impact makes Bind, Puncture Marrow, Slash Rend, and the Tau the mods add is counted as it', () => {
    const one = (phys, type) => { const r = W.computeWeapon(fit(gun(), [sensate, phys])); return near(r.perType[type], W.quantize(32 * 0.9, 32)) && !r.perType.Tau && r.tauCombo.type === type && r.tauCombo.estimate === true; };
    return one(rupture, 'Bind') && one(piercing, 'Marrow') && one(sawtooth, 'Rend');
  });
  T('Tau with a physical mod after the Tau mod: the physical mod still raises the weapon\'s own physical damage, and the result says which mod decides is an estimate', () => {
    const r = W.computeWeapon(fit(gun(), [sensate, rupture]));
    return near(r.perType.Impact, W.quantize(16 * 1.9, 32)) && r.notModelled.some(x => /Bind.*estimate/.test(x));
  });
  T('Tau: the weapon\'s own physical damage does not set a combination off', () => {
    const r = W.computeWeapon(fit(gun(), [sensate, serration]));
    return r.tauCombo === null && near(r.perType.Tau, W.quantize(32 * 0.9, 32) * 2.65);
  });
  T('Tau: with two physical mods the one in the earliest slot decides, and the other is named', () => {
    const a = W.computeWeapon(fit(gun(), [sawtooth, sensate, rupture])), b = W.computeWeapon(fit(gun(), [rupture, sensate, sawtooth]));
    return a.tauCombo.type === 'Rend' && a.tauCombo.others.join() === 'Bind' && b.tauCombo.type === 'Bind' && b.tauCombo.others.join() === 'Rend';
  });
  T('Tau: a weapon\'s own Tau damage stays Tau beside the combination', () => {
    const own = gun({ damagePerShot: pad([16, 8, 8], 14).concat([32, 0, 0, 0, 0, 0]), totalDamage: 64 });
    const r = W.computeWeapon(fit(own, [sensate, rupture]));
    return near(r.perType.Tau, 32) && near(r.perType.Bind, W.quantize(64 * 0.9, 64)) && r.tauCombo.type === 'Bind';
  });
  T('Tau (notes): a weapon with no physical damage of its own (like the Haalvu or a Grimoire) makes no combination; its Tau stays Tau', () => {
    const noPhys = gun({ damagePerShot: pad([0, 0, 0, 32], 20), totalDamage: 32 });
    const r = W.computeWeapon(fit(noPhys, [sensate, rupture]));
    return r.tauCombo === null && !r.perType.Bind && near(r.perType.Tau, W.quantize(32 * 0.9, 32)) && !r.notModelled.some(x => /Bind/.test(x));
  });
  T('Tau: the elements still combine as before beside it (Heat + Cold = Blast)', () => {
    const r = W.computeWeapon(fit(gun(), [hellfire, sensate, cryo]));
    return near(r.perType.Blast, W.quantize(32 * 1.8, 32)) && near(r.perType.Tau, W.quantize(32 * 0.9, 32)) && !r.perType.Heat && !r.perType.Cold;
  });
  T('Tau: a mod or arcane that waits for a Tau, Bind, Marrow or Rend status is read as a condition to check against the loadout', () => {
    const N = window.PantheonNeeds;
    if (!N || !N.needsOf) return true;
    const it = s => ({ name: 'x', uniqueName: '/x', levelStats: [{ stats: [s] }] });
    const a = N.needsOf(it('On Bind Status Effect:\r\n+50% Damage for 9s')), b = N.needsOf(it('On Melee Tau Status:\r\n+50% Damage for 9s')), c = N.review(it('On Rend Status Effect:\r\n+50% Damage for 9s'));
    return a.length === 1 && a[0].element === 'Bind' && a[0].own === false && b[0].element === 'Tau' && b[0].own === true && c.understood === true && N.ELEMENTS.includes('Marrow') && N.ELEMENTS.includes('Heat');
  });
  T('Tau card: the hover text has words for Tau\'s combinations (an estimate only where the Tau notes leave something out, saying what) and for an unnamed type', () =>
    typeof damageTypeWords !== 'function' || (/pulled/.test(damageTypeWords('Bind')) && !/Estimate/.test(damageTypeWords('Bind')) && !/Estimate/.test(damageTypeWords('Rend')) &&
      /Estimate\. .*each stack after the first/.test(damageTypeWords('Marrow')) && /newer|added this damage type/.test(damageTypeWords('Unknown damage 21')) && damageTypeWords('Heat') === ''));

  // ---------- The made-up update: two versions of the game files ----------
  const frame = (id, name, passive, abilities) => ({ uniqueName: id, name, productCategory: 'Suits', passiveDescription: passive, abilities: abilities.map(a => ({ abilityUniqueName: a[0], abilityName: a[1], description: a[2] })) });
  const oldAbilities = [['/A/1', 'Roar', 'Old <DT_FIRE_COLOR>words'], ['/A/2', 'Stomp', 'Same'], ['/A/3', 'Gone', 'Leaves'], ['/A/5', 'Plain', 'No rule here']];
  const newAbilities = [['/A/1', 'Roar', 'New words'], ['/A/2', 'Big Stomp', 'Same'], ['/A/4', 'Fresh', 'Arrives'], ['/A/5', 'Plain', 'No rule, new words']];
  const before = {
    ExportWeapons: { ExportWeapons: [gun(), gun({ name: 'Steady Gun', uniqueName: '/T/Steady' }), gun({ name: 'Old Blade', uniqueName: '/T/OldBlade', productCategory: 'Melee' })] },
    ExportUpgrades: { ExportUpgrades: [serration, mod('Old Mod', ['+10% Damage'])] },
    ExportRelicArcane: { ExportRelicArcane: [] },
    ExportWarframes: { ExportWarframes: [frame('/P/Alpha', 'Alpha', 'Old passive', oldAbilities), frame('/P/AlphaPrime', 'Alpha Prime', 'Old passive', oldAbilities)], ExportAbilities: [{ abilityUniqueName: '/A/1', abilityName: 'Roar', description: 'x' }] },
    ExportRegions: { ExportRegions: [{ uniqueName: 'SolNode1', name: 'Old Node', systemName: 'Earth', factionIndex: 0, missionIndex: 1 }] },
    ExportSentinels: { ExportSentinels: [{ uniqueName: '/S/Bot', name: 'Bot', productCategory: 'Sentinels' }] }
  };
  const after = {
    ExportWeapons: { ExportWeapons: [gun({ criticalChance: 0.25 }), gun({ name: 'Steady Gun', uniqueName: '/T/Steady' }), strange,
      { name: 'Card Deck', uniqueName: '/T/Deck', productCategory: 'CardDecks', damagePerShot: pad([5], 20), totalDamage: 5 }, { name: 'Wikiless Blade', uniqueName: '/T/Blade', productCategory: 'Melee', damagePerShot: pad([0, 0, 50], 20), totalDamage: 50 }] },
    ExportUpgrades: { ExportUpgrades: [serration, sensate, mod('Odd Rounds', ['+90% <DT_NEWTHING_COLOR>Newthing']), mod('Hound Trick', ['+10% Damage'], { type: 'HOUND GAMBIT' }),
      mod('Waiting Mod', ['On Portau Win:\r\n+50% Damage for 9s'])] },
    ExportRelicArcane: { ExportRelicArcane: [{ name: 'Arcane Fresh', uniqueName: '/Arc/Fresh', levelStats: [{ stats: ['+10% <DT_NEWTHING_COLOR>Newthing'] }] }] },
    ExportWarframes: { ExportWarframes: [frame('/P/Alpha', 'Alpha', 'New passive', newAbilities), frame('/P/AlphaPrime', 'Alpha Prime', 'New passive', newAbilities),
      frame('/P/Brysko', 'Madeup Detective', 'A passive', [['/A/B1', 'Card Throw', 'Throws'], ['/A/B2', 'Roar', 'x']])], ExportAbilities: [{ abilityUniqueName: '/A/1', abilityName: 'Roar', description: 'x' }] },
    ExportRegions: { ExportRegions: [{ uniqueName: 'SolNode1', name: 'Old Node', systemName: 'Earth', factionIndex: 0, missionIndex: 1 },
      { uniqueName: 'TauNode1', name: 'Ring Road', systemName: 'Madeup Ring', factionIndex: 12, missionIndex: 44 }, { uniqueName: 'TauNode2', name: 'Lounge', systemName: 'Madeup Ring', factionIndex: 12, missionIndex: 7 }] },
    ExportSentinels: { ExportSentinels: [{ uniqueName: '/S/Bot', name: 'Bot', productCategory: 'Sentinels' }] }
  };
  const names = { places: ['Earth'], factions: { 0: 'Grineer' }, missions: { 1: 'Exterminate', 7: 'Spy' } };

  T('future update: the catalogue takes a kind of weapon it has never seen, files it under "other", and drops nothing', () => {
    const rows = G.buildCatalogue(after), deck = rows.find(r => r.id === '/T/Deck');
    return !!deck && G.groupOf(deck) === 'other' && rows.some(r => r.id === 'TauNode1') && rows.some(r => r.id === '/M/SensateRounds') && rows.some(r => r.id === '/P/Brysko');
  });
  T('future update: new kinds of thing are named, each with what a player sees meanwhile', () => {
    const k = U.newKinds(before, after, names), has = (field, value) => k.find(x => x.field === field && String(x.value) === String(value));
    return !!has('productCategory', 'CardDecks') && !!has('type', 'HOUND GAMBIT') && !!has('systemName', 'Madeup Ring') && !!has('factionIndex', 12) && !!has('missionIndex', 44) &&
      !has('missionIndex', 7) && !has('productCategory', 'LongGuns') && !has('systemName', 'Earth') && has('systemName', 'Madeup Ring').count === 2 && k.every(x => x.effect.length > 20 && x.isNew === true);
  });
  T('future update: a mission type that is new to the game but that Pantheon has a name for is not listed', () => !U.newKinds(before, after, names).some(x => x.field === 'missionIndex' && x.value === 7));
  T('no older version kept: only what Pantheon has no name for is listed, and it is not called new', () => {
    const k = U.newKinds(null, after, names);
    return k.length === 3 && k.every(x => x.isNew === null && x.named === false) && k.some(x => x.field === 'factionIndex' && x.value === 12) && k.some(x => x.field === 'missionIndex' && x.value === 44) && k.some(x => x.value === 'Madeup Ring');
  });
  T('future update: weapons with unnamed damage and mod text with an unknown colour tag are found', () => {
    const d = U.damage(after, D, W.DT_TAG);
    return d.slots.length === 1 && d.slots[0].name === 'Strange Gun' && d.slots[0].slots[0].type === 'Unknown damage 21' &&
      d.tags.length === 1 && d.tags[0].tag === 'NEWTHING' && d.tags[0].count === 2 && d.tags[0].examples.includes('Odd Rounds') && d.tags[0].examples.includes('Arcane Fresh');
  });
  T('today\'s kind of data: nothing is reported as a new damage type', () => { const d = U.damage(before, D, W.DT_TAG); return d.slots.length === 0 && d.tags.length === 0; });

  const addedOf = () => { const a = {}; for (const key of Object.keys(after)) a[key] = G.diffFile(before[key], after[key]).added; return a; };
  const wikiStub = { weaponAttacks: { '/T/Strange': {} }, weaponSlots: { '/T/Strange': {}, '/T/Deck': {} }, weaponMelee: {}, abilities: { frames: {}, abilities: { Roar: {} } } };
  T('future update: how well Pantheon reads what was added (mods, arcanes, weapons, a Warframe)', () => {
    const h = U.handled(addedOf(), after, { auditMods: W.auditMods, reviewAll: window.PantheonNeeds ? window.PantheonNeeds.reviewAll : null, unknownSlots: D.unknownSlots, wiki: wikiStub, rules: { Roar: {} } });
    const blade = h.weapons.find(x => x.name === 'Wikiless Blade'), odd = h.weapons.find(x => x.name === 'Strange Gun'), f = h.frames[0];
    return h.mods.total === 4 && h.mods.otherKinds === 1 && h.mods.read.counted === 1 && h.mods.cannotRead.some(u => u.mods.includes('Odd Rounds')) &&
      h.arcanes.total === 1 && h.arcanes.cannotRead.length === 1 &&
      h.weapons.length === 3 && blade.wiki.melee === false && blade.wiki.attacks === false && odd.unknownDamage.join() === 'Unknown damage 21' && odd.wiki.attacks === true && odd.wiki.melee === null &&
      h.frames.length === 1 && f.name === 'Madeup Detective' && f.inTable === false && f.abilities.length === 2 && f.abilities[1].inTable === true && f.abilities[1].hasRule === true && f.abilities[0].inTable === false &&
      h.other.length === 1 && h.other[0][0] === 'ExportRegions' && h.other[0][1] === 2;
  });
  T('future update: a new mod with a condition Pantheon has no rule for is named', () => {
    if (!window.PantheonNeeds) return true;
    const h = U.handled(addedOf(), after, { reviewAll: window.PantheonNeeds.reviewAll });
    return h.mods.conditions !== null && h.mods.conditions.total === 4 && h.mods.read === null;
  });
  T('handled: with no tools handed in, nothing is called read', () => { const h = U.handled(addedOf(), after, {}); return h.mods.read === null && h.mods.conditions === null && h.weapons[0].wiki === null && h.frames[0].inTable === null; });

  // ---------- Abilities the update worded differently ----------
  const changes = U.abilityChanges(before.ExportWarframes, after.ExportWarframes);
  T('ability changes: a new description, a new name, an ability added, one taken out, a passive reworded', () => {
    const of = (kind, ability) => changes.filter(c => c.frame === 'Alpha' && c.kind === kind && c.ability === ability);
    return of('text', 'Roar').length === 1 && of('text', 'Roar')[0].from === 'Old words' && of('text', 'Roar')[0].to === 'New words' && of('renamed', 'Big Stomp')[0].from === 'Stomp' &&
      of('added', 'Fresh').length === 1 && of('removed', 'Gone').length === 1 && of('passive', '').length === 1 && of('text', 'Big Stomp').length === 0 && !changes.some(c => c.frame === 'Madeup Detective');
  });
  T('ability changes: the same files give none', () => U.abilityChanges(after.ExportWarframes, after.ExportWarframes).length === 0 && U.abilityChanges(null, after.ExportWarframes).length === 0);
  const book = U.ruleBook({ rules: { Roar: {}, Stomp: {} }, buffs: { Roar: {} }, passives: { alpha: { frames: ['Alpha'] } }, kit: [{ match: { kind: 'ability', name: 'Gone' } }, { match: { kind: 'mod', name: 'Plain' } }] });
  T('hand-written work: the book lists every part by the name it hangs on', () =>
    book.abilities.get('Roar').length === 2 && book.abilities.get('Stomp').length === 1 && book.abilities.get('Gone').length === 1 && !book.abilities.has('Plain') && book.frames.get('Alpha').length === 1);
  const staleList = U.stale(changes, book);
  T('stale: only changes Pantheon has hand-written work for, a Prime and its Warframe once, a renamed ability under its old name', () => {
    const kinds = staleList.map(s => s.kind + ':' + s.ability).sort().join();
    return staleList.length === 4 && kinds === 'passive:,removed:Gone,renamed:Big Stomp,text:Roar' && staleList.find(s => s.kind === 'text').parts.length === 2;
  });
  T('stale: an ability page gets one plain sentence, and an unchanged ability none', () =>
    /description/.test(U.warningFor('Roar', staleList, [])) && /renamed/.test(U.warningFor('Stomp', staleList, [])) && /took this ability out/.test(U.warningFor('Gone', staleList, [])) &&
    U.warningFor('Plain', staleList, []) === '' && U.warningFor('Fresh', staleList, []) === '' && U.warningFor('Roar', [], []) === '');
  T('wiki changes: abilities the wiki changed, hand-written ones first, and the page warning for those only', () => {
    const file = { comparedAt: 5, abilities: { Plain: { at: 5, changes: ['strength: 10 -> 12'] }, Roar: { at: 5, changes: ['strength: 50 -> 60', 'row added: cap'] } } };
    const w = U.wikiStale(file, book);
    return w.length === 2 && w[0].ability === 'Roar' && w[0].parts.length === 2 && w[0].changes.length === 2 && w[1].parts.length === 0 &&
      /wiki changed/.test(U.warningFor('Roar', [], w)) && U.warningFor('Plain', [], w) === '' && /both/.test(U.warningFor('Roar', staleList, w)) && U.wikiStale(null, book).length === 0 && U.wikiStale({ abilities: {} }, book).length === 0;
  });
  T('hand-written work: the real registries give a book (Roar: numbers and weapon buff; Excalibur\'s passive)', () => {
    const A = window.PantheonAbilities, L = window.PantheonLoadout;
    if (!A || !L) return true;
    const real = U.ruleBook({ rules: A.RULES, buffs: L.BUFF_RULES, kit: window.PantheonSustainKit, passives: W.FRAME_PASSIVES, invisible: window.PantheonNeeds && window.PantheonNeeds.INVISIBLE_ABILITIES });
    return real.abilities.size > 100 && real.abilities.get('Roar').length >= 2 && real.frames.has('Excalibur') && [...real.abilities.keys()].every(k => typeof k === 'string' && k.length > 0);
  });

  // ---------- Builds that give other numbers ----------
  T('builds: worked out with both versions; moved, the same, gone and new are told apart, the moved first', () => {
    const list = [
      { label: 'Steady build', weapon: '/T/Steady', mods: [{ id: '/M/Serration', rank: 0 }] },
      { label: 'Testgun build', weapon: '/T/Gun', mods: [{ id: '/M/Serration', rank: 0 }, null] },
      { label: 'Old mod build', weapon: '/T/Gun', mods: [{ id: '/M/OldMod', rank: 0 }] },
      { label: 'New gun build', weapon: '/T/Strange', mods: [] }
    ];
    const m = U.buildsMoved(list, before, after, W.computeWeapon), by = l => m.find(x => x.label === l);
    const crit = by('Testgun build').changes.find(c => c.field === 'critChance');
    return m.length === 4 && m[0].state === 'gone' && m[0].label === 'Old mod build' && m[0].missing.join() === 'OldMod' && m[1].state === 'moved' && by('Testgun build').state === 'moved' &&
      near(crit.from, 0.2) && near(crit.to, 0.25) && U.changeText(crit) === '+25%' && by('Testgun build').changes.some(c => c.field === 'burstDps') &&
      by('Steady build').state === 'same' && by('Steady build').changes.length === 0 && by('New gun build').state === 'new';
  });
  T('builds: a damage type that appears or goes is a change of its own', () => {
    const a2 = Object.assign({}, after, { ExportWeapons: { ExportWeapons: [gun({ damagePerShot: pad([16, 8, 8], 14).concat([32, 0, 0, 0, 0, 0]), totalDamage: 64 })] } });
    const m = U.buildsMoved([{ label: 'b', weapon: '/T/Gun', mods: [] }], before, a2, W.computeWeapon);
    return m[0].state === 'moved' && m[0].changes.some(c => c.field === 'type:Tau' && U.changeText(c) === 'new');
  });
  T('builds: a build that cannot be worked out is a problem with its reason, not a crash', () => {
    const m = U.buildsMoved([{ label: 'b', weapon: '/T/Gun', mods: [] }], before, after, () => { throw new Error('boom'); });
    return m[0].state === 'problem' && m[0].problem === 'boom' && U.buildsMoved(null, before, after, W.computeWeapon).length === 0;
  });

  // ---------- The whole in one line ----------
  T('summary: counts what needs a look, and says so when nothing does', () => {
    const h = U.handled(addedOf(), after, { auditMods: W.auditMods, unknownSlots: D.unknownSlots, wiki: wikiStub });
    const s = U.summary({ kinds: U.newKinds(before, after, names), damage: U.damage(after, D, W.DT_TAG), handled: h, stale: staleList, wiki: [], moved: [{ state: 'moved', changes: [] }, { state: 'same', changes: [] }] });
    const none = U.summary({ kinds: [], damage: { slots: [], tags: [] }, handled: null, stale: [], wiki: [], moved: [] });
    return s.level === 'look' && s.counts.kinds === 5 && s.counts.damage === 2 && s.counts.stale === 4 && s.counts.moved === 1 && s.counts.unread >= 2 && /To look at/.test(s.line) &&
      none.level === 'ok' && /Nothing found/.test(none.line) && U.summary(null).level === 'ok';
  });

  // ---------- The page: "After a game update" (app/js/update-check.js), worked out and drawn without a helper ----------
  if (typeof updateWork === 'function' && typeof updateDraw === 'function') {
    if (typeof window.plainDetails !== 'function') window.plainDetails = (key, summary, ...kids) => el('details', { 'data-details': key }, el('summary', {}, summary), ...kids);
    const builds = [{ label: 'Testgun build', weapon: '/T/Gun', mods: [{ id: '/M/Serration', rank: 0 }] }, { label: 'Steady build', weapon: '/T/Steady', mods: [] }, { label: 'Old mod build', weapon: '/T/Gun', mods: [{ id: '/M/OldMod', rank: 0 }] }];
    const wikiNow = Object.assign({}, wikiStub, { changes: { abilities: { Roar: { at: 1, changes: ['strength: 50 -> 60'] } } } });
    const box = nodes => { const d = document.createElement('div'); d.append(...nodes); return d; };
    T('update page: the whole check is worked out from two versions\' files', () => {
      const r = updateWork({ before, after, wiki: wikiNow, builds, names });
      return r.haveBefore === true && r.kinds.length === 5 && r.damage.slots.length === 1 && r.handled.weapons.length === 3 && r.game.length > 0 && r.moved.length === 3 && r.wiki.length === 1 && r.summary.level === 'look';
    });
    T('update page: it is drawn in plain words, with no style attribute anywhere (the helper\'s page rules refuse them)', () => {
      const d = box(updateDraw(updateWork({ before, after, wiki: wikiNow, builds, names }), { previous: 'old', current: 'new' })), text = d.textContent;
      return d.querySelector('[data-update-check="look"]') !== null && d.querySelector('[data-update-kinds="5"]') !== null && d.querySelector('[data-update-damage="1"]') !== null &&
        d.querySelector('[data-builds-moved="1"]') !== null && d.querySelectorAll('[style]').length === 0 &&
        /Strange Gun/.test(text) && /Madeup Ring/.test(text) && /Compared: game version old with new/.test(text) && /Madeup Detective/.test(text) && /Odd Rounds/.test(text) &&
        /Old mod build — no longer in the game data: OldMod/.test(text) && /critical chance 0.2 → 0.25 \(\+25%\)/.test(text) && /Abilities the wiki changed/.test(text) && /How we worked it out/.test(text);
    });
    T('update page: with no older version kept it says so, and still names what Pantheon has no name for', () => {
      const r = updateWork({ before: {}, after, wiki: wikiStub, builds, names }), d = box(updateDraw(r, null)), text = d.textContent;
      return r.haveBefore === false && r.handled === null && r.moved === null && /No older game version is kept/.test(text) && /Kinds of thing Pantheon has no name for/.test(text) && /A new damage type/.test(text) &&
        d.querySelector('[data-builds-moved]') === null && /3 kinds of thing Pantheon has no name for/.test(r.summary.line) && !/new kinds/.test(r.summary.line);
    });
    T('update page: an update that changes nothing Pantheon cannot read says so in one line', () => {
      const r = updateWork({ before, after: before, wiki: wikiStub, builds: [], names }), d = box(updateDraw(r, { previous: 'a', current: 'b' }));
      return r.summary.level === 'ok' && d.querySelector('[data-update-check="ok"]') !== null && /Nothing found/.test(d.textContent);
    });
    T('update page: the version to compare with is the one you kept, else the one before the newest; a kept version that is the current one compares nothing', () => {
      const had = Object.getOwnPropertyDescriptor(window, 'dataStatus');
      const at = s => { window.dataStatus = s; const b = updateBase(), line = updateKeepLine(); return { b, pair: updatePair(), kept: line ? line.getAttribute('data-update-kept') : null, text: line ? line.textContent : '' }; };
      const none = at({ current: { build: 'b3' } }), prev = at({ current: { build: 'b3', previousBuild: 'b2' } });
      const kept = at({ current: { build: 'b3', previousBuild: 'b2' }, kept: { build: 'b1', at: 5 } }), same = at({ current: { build: 'b3', previousBuild: 'b2' }, kept: { build: 'b3', at: 5 } }), noData = at(null);
      if (had) Object.defineProperty(window, 'dataStatus', had); else delete window.dataStatus;
      return none.b === null && none.pair === '' && none.kept === '' && /Keep this version/.test(none.text) && prev.b.build === 'b2' && prev.b.kept === false && prev.pair === 'b2>b3' &&
        kept.b.build === 'b1' && kept.b.kept === true && kept.pair === 'b1>b3' && kept.kept === 'b1' && /Stop keeping it/.test(kept.text) &&
        same.b.build === 'b2' && same.kept === 'b3' && /nothing to compare yet/.test(same.text) && noData.b === null && noData.kept === null;
    });
    T('update page: an ability\'s page gets the warning once the check knows of a change', () => {
      const keep = { game: updateState.game, stale: updateState.stale };
      updateState.stale = staleList;
      const got = updateAbilityWarning('Roar'), none = updateAbilityWarning('Plain');
      Object.assign(updateState, keep);
      return /may be out of date/.test(got) && none === '' && updateAbilityWarning('Roar') === '';
    });
  }
  // (s57) The warning reaches the rules written by hand that hang on items: Arcane Impetus and the Syndicate weapons.
  T('update: a mod, arcane or weapon the update reworded is flagged when Pantheon wrote rules for it (Arcane Impetus, its companion mods, a Syndicate weapon by its name); the wiki\'s damage-type table flags the status rules', () => {
    const book = U.ruleBook({ impetus: { noStack: ['Sickening Pulse'], everyKind: [], companionMods: ['Coolant Leak'], bondCarriers: [] }, syndicate: { Telos: 'Truth' } });
    const before = { ExportUpgrades: { ExportUpgrades: [{ uniqueName: '/M/Coolant', name: 'Coolant Leak', description: 'Freezes.', levelStats: [{ stats: ['old'] }] }, { uniqueName: '/M/Other', name: 'Other Mod', description: 'Same.' }] },
      ExportRelicArcane: { ExportRelicArcane: [{ uniqueName: '/A/Imp', name: 'Arcane Impetus', levelStats: [{ stats: ['+1 stack'] }] }] },
      ExportWeapons: { ExportWeapons: [{ uniqueName: '/W/TelosBoltor', name: 'Telos Boltor', description: 'Gas cloud.' }, { uniqueName: '/W/Braton', name: 'Braton', description: 'Rifle.' }] } };
    const after = { ExportUpgrades: { ExportUpgrades: [{ uniqueName: '/M/Coolant', name: 'Coolant Leak', description: 'Freezes.', levelStats: [{ stats: ['new'] }] }, { uniqueName: '/M/Other', name: 'Other Mod', description: 'Changed.' }] },
      ExportRelicArcane: { ExportRelicArcane: [{ uniqueName: '/A/Imp', name: 'Arcane Impetus', levelStats: [{ stats: ['+2 stacks'] }] }] },
      ExportWeapons: { ExportWeapons: [{ uniqueName: '/W/TelosBoltor', name: 'Telos Boltor', description: 'Toxic cloud.' }, { uniqueName: '/W/Braton', name: 'Braton', description: 'Rifle, reworded.' }] } };
    const items = U.itemChanges(before, after), stale = U.stale(items, book), names = stale.map(x => x.item).sort().join('|');
    const warn = U.warningFor('Telos Boltor', stale, []);
    return items.length === 5 && names === 'Arcane Impetus|Coolant Leak|Telos Boltor' && book.abilities.get('Sickening Pulse')[0] === 'how it counts for Arcane Impetus' &&
      /radial effect/.test(warn) && U.warningFor('Braton', stale, []) === '' && U.itemChanges(null, after).length === 0 &&
      U.tableStale({ tables: { 'damage-types': { added: 0, removed: 0, changed: 2 } } }, 'damage-types') === true && U.tableStale({ tables: { 'damage-types': { added: 0, removed: 0, changed: 0 } } }, 'damage-types') === false && U.tableStale({}, 'damage-types') === false;
  });
})(window.PantheonTest);
