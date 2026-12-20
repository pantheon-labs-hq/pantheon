// Tests for the reader layer (app/js/engine/reader.js, data convergence): the one slot table, rolls as fractions and
// Helminth secretions as percents, with bad input. Every item id here is made up.
'use strict';

(function (T) {
  const R = window.PantheonReader, C = window.PantheonCapacity;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  T('reader: the slot table: eight mod slots and their extra slots by list; ten for a companion, twelve for a Necramech', () =>
    same(R.slotLayout('Suits'), { slots: 8, extra: ['aura', 'exilus'] }) && same(R.slotLayout('Melee'), { slots: 8, extra: ['stance', 'exilus'] }) &&
    same(R.slotLayout('LongGuns'), { slots: 8, extra: ['exilus'] }) && same(R.slotLayout('SpaceGuns'), { slots: 8, extra: ['exilus'] }) &&
    same(R.slotLayout('KubrowPets'), { slots: 10, extra: [] }) && same(R.slotLayout('MechSuits'), { slots: 12, extra: [] }) && same(R.slotLayout('SpaceSuits'), { slots: 8, extra: [] }));
  T('reader: an exalted item is laid out as the thing it is; a melee one with no stance slot has its Exilus at 8; a Hound or Kavat of a Warframe is a companion by its id', () =>
    same(R.slotLayout('SpecialItems', 'Primary'), { slots: 8, extra: ['exilus'] }) && same(R.slotLayout('SpecialItems', { kind: 'Melee', stance: false }), { slots: 8, extra: ['exilus'] }) &&
    same(R.slotLayout('SpecialItems', { kind: 'Melee' }), { slots: 8, extra: ['stance', 'exilus'] }) && same(R.slotLayout('SpecialItems', 'companion'), { slots: 10, extra: [] }) &&
    same(R.slotLayout('SpecialItems', { itemType: '/Made/Up/Kavat/MadeUpKavatPowerSuit' }), { slots: 10, extra: [] }) &&
    same(R.slotLayout('SpecialItems', { itemType: '/Made/Up/Kavat/MadeUpKavatWeapon' }), { slots: 8, extra: [] }) && same(R.slotLayout('SpecialItems'), { slots: 8, extra: [] }));
  T('reader: bad input gets the eight mod slots, never a throw; the table handed out cannot be changed through what it returns', () => {
    const bad = [null, undefined, 5, {}, [], 'NoSuchList'].every(l => same(R.slotLayout(l), { slots: 8, extra: [] })) && same(R.slotLayout('SpecialItems', { kind: 'nope' }), { slots: 8, extra: [] });
    const a = R.slotLayout('Suits'); a.extra.push('x');
    return bad && same(R.slotLayout('Suits').extra, ['aura', 'exilus']);
  });
  T('reader: capacity.js lays slot polarities out by the same table (Suits: aura and Exilus after the eight; a companion\'s ten reversed)', () => {
    const s = C.slotPolarities([{ Slot: 0, Value: 'AP_ATTACK' }, { Slot: 8, Value: 'AP_POWER' }, { Slot: 9, Value: 'AP_TACTIC' }], 'Suits');
    const k = C.slotPolarities([{ Slot: 0, Value: 'AP_DEFENSE' }, { Slot: 9, Value: 'AP_WARD' }], 'KubrowPets');
    return s.mods[7] === 'AP_ATTACK' && s.aura === 'AP_POWER' && s.exilus === 'AP_TACTIC' && k.mods.length === 10 && k.mods[9] === 'AP_DEFENSE' && k.mods[0] === 'AP_WARD';
  });
  T('reader: a roll as a fraction of the most it can be (0 to 1); not a number is null, never NaN', () =>
    R.rollFraction(0) === 0 && R.rollFraction(R.ROLL_MAX) === 1 && Math.abs(R.rollFraction(R.ROLL_MAX / 2) - 0.5) < 1e-9 && R.rollFraction(-5) === 0 && R.rollFraction(R.ROLL_MAX * 3) === 1 &&
    [null, undefined, '', 'x', NaN, Infinity, true, {}].every(v => R.rollFraction(v) === null) && R.rollFraction('536870911') > 0.49);
  T('reader: a Helminth secretion count is tenths of a percent of its tank (310 = 31%); bad counts are 0', () =>
    R.secretionPercent(310) === 31 && R.secretionPercent(1000) === 100 && R.secretionPercent('55') === 5.5 && [null, undefined, '', 'x', NaN, -4, true].every(v => R.secretionPercent(v) === 0));
  T('reader: a valence bonus whose roll is not a number is no bonus, not "NaN%" (account.js through the reader)', () => {
    const fp = v => JSON.stringify({ buffs: [{ Tag: 'InnateHeatDamage', Value: v }] });
    const inv = v => ({ LongGuns: [{ ItemType: '/Made/Up/KuvaRifle', ItemId: { $oid: 'f'.repeat(24) }, XP: 0, UpgradeType: '/Lotus/Weapons/Grineer/KuvaLich/UpgradeKeys/InnateDamageRandomMod', UpgradeFingerprint: fp(v) }] });
    const a = window.PantheonAccount.buildAccount(inv(R.ROLL_MAX), []).arsenal[0], b = window.PantheonAccount.buildAccount(inv('junk'), []).arsenal[0];
    return a.valence && a.valence.percent === 60 && b.valence === null;
  });
})(window.PantheonTest);
