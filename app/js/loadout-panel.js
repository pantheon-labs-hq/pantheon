// The panel of one item of a loadout (2026-12-28, asked: "Users should be able to click on an item in a loadout to bring
// up a bigger panel view of the mod config that shows full arsenal stats and mod cards. The panel should have a section
// on the side for the other elements in the loadout that are contributing to that item's stats").
//
// loadoutPanelOpen(lo, slot, opt) opens it over any page, for any loadout: the one on Hephaestus's Loadout tab, one of
// the player's in-game loadouts, or one a friend shared. It reads; it changes no loadout and nothing on the benches: the
// calculations use the Loadout tab's and the weapon bench's own functions on a loadout put there for the moment and taken
// away again (loPanelWith).
//
// What another part adds is found by working the item out twice, with and without that part (PantheonLoadoutAdds). So the
// figures agree with the mod screens, and one part's figure holds what it does through others (Ability Strength raising an
// exalted weapon, a health mod raising a companion's Link Vitality).
'use strict';

// Runs fn with lo as the loadout being looked at; the Loadout tab's loadout, the weapon on the bench and the kept
// ability buffs are as they were afterwards. fn must not wait for anything.
function loPanelWith(lo, fn) {
  const heldLo = forgeLoadout.lo, bench = Object.assign({}, forge), save = forgeSaveOpen, buffs = Object.assign({}, forgeLoadoutBuffCache);
  forgeLoadout.lo = lo;
  try { return fn(); }
  finally { forgeLoadout.lo = heldLo; for (const k of Object.keys(forge)) if (!(k in bench)) delete forge[k]; Object.assign(forge, bench); forgeSaveOpen = save; Object.assign(forgeLoadoutBuffCache, { frame: null, names: [] }, buffs); }
}
const loPanelBuffKey = b => b.id || b.ability + '|' + b.kind;
// A buff list with the player's ticks and moments (view.buffs, view.points).
const loPanelTicked = (list, view) => list.map(b => Object.assign({}, b, { on: !!view.buffs[loPanelBuffKey(b)] }, b.points && view.points[loPanelBuffKey(b)] ? { point: view.points[loPanelBuffKey(b)] } : {}));

// The Warframe of the loadout being looked at, as the Warframe planner's build. null without one.
function loPanelFrame(idx) {
  const thing = forgeLoadoutThing('frame'), who = forgeLoadoutWearer(thing);
  if (!who || !thing.frame) return null;
  const cfg = forgeLoadoutCfgOf(thing) || { mods: [], arcanes: [], extra: [] }, st = frameExtraEmpty();
  frameForgeBodyConfig(idx, st, cfg);
  const second = (cfg.extra || []).find(s => s && idx.auraById.get(s.type) && (!st.aura || s.type !== st.aura.id || cfg.aura));
  st.aurab = second && cfg.aura ? { id: second.type, rank: Number(second.rank) || 0 } : null;
  return { thing, who, frame: thing.frame, cfg, st, build: loPanelFrameBuild(idx, st, who.shards) };
}
function loPanelFrameBuild(idx, st, shards, aura2) {
  const b = PantheonFramePlanner.emptyBuild(), at = (s, byId) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank } : null; };
  b.mods = st.mods.map(s => at(s, idx.modById)); b.aura = at(st.aura, idx.auraById); b.aura2 = aura2 || at(st.aurab, idx.auraById); b.exilus = at(st.exilus, idx.modById);
  b.arcanes = [0, 1].map(i => at((st.arcanes || [])[i], idx.arcaneById));
  b.shards = (shards || []).filter(s => s && s.colour).slice(0, 5).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
  if (st.helminth) b.helminth = { ability: st.helminth.ability, slot: st.helminth.slot || 1 };
  return b;
}
// A friend's loadout: its Focus ways are not known, so none of the player's own are counted on it.
const loPanelFriend = () => { const s = forgeLoadout.lo.slots.frame; return !!(s && s.build && !forgeLoadoutOwn(s.itemId)); };
function loPanelFocusBuffs() { return loPanelFriend() ? [] : forgeLoadoutFocusBuffs(); }

// ---- The numbers of one item, as the loadout being looked at carries it ------------------------------------------
// view: { buffs, points (what is ticked), mode (the fire mode shown) }. -> { kind: 'weapon', w, build, more (for
// weaponStatsBox), rows, buffs, notes, grid (what its slots hold) } or { kind: 'frame' | 'companion', rows, ... }; null
// when Pantheon has no numbers for it.
function loPanelWork(idx, slot, view) {
  const E = PantheonLoadout, thing = forgeLoadoutThing(slot);
  if (!thing) return null;
  const fr = forgeLoadoutThing('frame'), f = fr && fr.frame;
  const x = E.EXALTED.includes(slot) && f ? frameForgeCarried(f).find(z => z.id === thing.type) || null : null;
  if (slot === 'frame') return loPanelWorkFrame(idx, loPanelFrame(idx), null);
  if (x && x.kind === 'body') return loPanelWorkFrame(idx, loPanelFrame(idx), { x, thing });
  if (x && x.kind === 'companion') return loPanelWorkGear(idx, thing, frameCarriedCompanion(x), x);
  if (x) return loPanelWorkExalted(idx, thing, x, view);
  if (slot === 'companion') return loPanelWorkGear(idx, thing, companionForgeList().find(c => c.uniqueName === PantheonCompanion.benchId({ type: thing.type, picture: thing.picture })) || null, null);
  if (slot === 'archwing' || slot === 'necramech') return loPanelWorkGear(idx, thing, vehicleBench.list().find(c => c.uniqueName === thing.type) || null, null);
  return thing.weapon ? loPanelWorkWeapon(idx, slot, thing, view) : null;
}
function loPanelModes(w, build, more) {
  const o = more || {};
  return PantheonAttacks.arsenalModes(PantheonWeapon, build, { split: o.split || null, formBuild: o.formBuild || build, wikiEntry: wiki && wiki.weaponAttacks ? wiki.weaponAttacks[w.uniqueName] : null,
    meleeForm: o.meleeForm || null, formRecord: typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.formRecord : null });
}
const loPanelModeRows = (modes, view) => PantheonLoadoutAdds.rowsOfMode((modes || []).find(m => m.index === (view.mode || 0)) || (modes || [])[0]);

// A weapon the loadout names: put on the bench as "Open the mod screen" does (forgeLoadoutOpen), and read off it.
function loPanelWorkWeapon(idx, slot, thing, view) {
  const w = thing.weapon, cfg = forgeLoadoutCfgOf(thing), carried = ['primary', 'secondary', 'melee', 'archgun'].includes(slot);
  forgeReset();
  forge.weaponId = w.uniqueName;
  if (thing.s.build && !thing.s.over) forgeFromSaved(Object.assign({}, thing.s.build, { id: null, weapon: w.uniqueName }));
  else if (cfg) forgeFromEquipped(idx, w, thing.own || {}, cfg);
  let buffs = [];
  if (carried) {
    forgeLoadoutFrameOnto(idx, w); forgeLoadoutGiveTo(idx, slot);
    buffs = forge.abilityBuffs = loPanelTicked(forgeLoadoutWeaponBuffs(forgeLoadoutAbilityBuffs(idx)).concat(loPanelFocusBuffs()), view);
  } else {
    Object.assign(forge, { frameFrom: null, frameKit: null, framePassive: '', aura: null, aura2: null, frameArcanes: [null, null], shards: [null, null, null, null, null], conditions: Object.assign({}, forge.conditions, { setPieces: {} }) });
    if (slot === 'companionWeapon') forgeLoadoutGiveTo(idx, slot, false);
  }
  // (Counted whatever is left out: the switch would turn itself off with the last of the Warframe's parts.)
  forge.use = Object.assign({}, forge.use, { frame: carried ? true : null });
  const warnings = forgeNeedsAudit(idx, w, carried).warnings;
  const bare = forgeEngineBuild(idx, w, forge).build, arc2 = forge.arcane2 && idx.arcaneById.get(forge.arcane2.id);
  bare.arcane2 = arc2 ? { mod: arc2, rank: forge.arcane2.rank } : null;
  const split = wiki && wiki.weaponAttacks ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null, perks = forgeUses('evo') ? forge.perks : [];
  const seen = forgeArsenalPerks(w, bare, split, perks);
  const more = { split: seen.split, formBuild: seen.formBuild, meleeForm: w.productCategory === 'Melee' && typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.meleeFormOf(w.name) : null };
  const modes = loPanelModes(w, seen.build, more), keep = {};
  for (const k of ['mods', 'exilus', 'stance', 'arcane', 'arcane2', 'riven', 'polarities', 'conditions', 'perks']) keep[k] = forge[k];
  return { kind: 'weapon', w, build: seen.build, more, modes, rows: loPanelModeRows(modes, view), buffs, grid: keep, warnings, notes: [] };
}
// An exalted weapon, as on the Warframe's page (hephaestus-frame.js, drawExtra): the ability's damage with the
// Warframe's Ability Strength, its arcanes, aura and shards, and the set mods on the other gear.
function loPanelWorkExalted(idx, thing, x, view) {
  const A = PantheonAbilities, fr = loPanelFrame(idx), st = frameExtraEmpty(), cfg = forgeLoadoutCfgOf(thing);
  if (!fr) return null;
  if (cfg) frameForgeCarriedConfig(idx, x, cfg, (wiki.abilities.frames[fr.frame.name] || {}).bodies, st);
  const measured = PantheonFramePlanner.measure(loPanelFrameCtx(fr.frame), fr.build).detail, strength = Number(measured.abilityStats.stats.strength), stats = measured.frameStats.stats || {};
  const cw = frameCarriedWeapon(x), xr = A.carriedWeapon ? A.carriedWeapon(wiki.abilities, cw.listed ? [cw.listed] : [], x, { strength: strength > 0 ? strength : 1, ramp: 'full' }) : null;
  const w = xr && xr.weapon.totalDamage > 0 ? xr.weapon : cw.weapon, at = (s, byId) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank } : null; };
  const ab = forgeLoadoutAbilityBuffs(idx).filter(b => PantheonLoadout.exaltedFits(b, w.name)).map(b => (Array.isArray(b.exalted) ? Object.assign({}, b, { exalted: null }) : b));
  const buffs = loPanelTicked(ab.concat(loPanelFocusBuffs()), view), aura = b => (b && PantheonWeapon.auraFits(b.mod, w) ? b : null);
  const stanceClass = frameCarriedStanceClass(x), sets = PantheonLoadout.setPieces(forgeLoadoutGear(idx), thing.slot);
  const build = { weapon: w, mods: st.mods.map(s => at(s, idx.modById)), exilus: at(st.exilus, idx.modById), arcane: at(st.arcane, idx.arcaneById), modSets: idx.modSets,
    frameArcanes: fr.build.arcanes.map(a => (a && PantheonWeapon.frameArcaneFits(a.mod, w) ? { mod: a.mod, rank: a.rank, active: true } : null)),
    aura: aura(fr.build.aura), aura2: aura(fr.build.aura2),
    extraSum: forgeExtraSum(PantheonWeapon.shardSum(fr.build.shards, w, { maxEnergy: stats.energy }).sum, buffs, w),
    conditions: { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: sets.pieces, aiming: false, weakPoint: false, triggered: false } };
  const modes = loPanelModes(w, build, null), pc = v => Math.round(v * 100) + '%', notes = [];
  if (w.exalted && !w.exalted.plain) notes.push(w.innateDamage > 0 ? w.exalted.ability + '\'s bonus times ' + fr.frame.name + '\'s Ability Strength is in its damage: +' + pc(w.innateDamage) + ', beside its mods\'.'
    : fr.frame.name + '\'s Ability Strength (' + pc(w.exalted.strength) + ') is in its damage.');
  else notes.push(fr.frame.name + '\'s Ability Strength does not change its numbers.');
  const stance = x.slot === 'Melee' && !x.posture ? PantheonCapacity.builtInStance(x.name, wiki.stances) : null;
  return { kind: 'weapon', w, build, more: null, modes, rows: loPanelModeRows(modes, view), buffs, notes, strength: w.exalted && !w.exalted.plain ? strength : null,
    grid: { mods: st.mods, exilus: st.exilus, stance: st.stance, arcane: st.arcane, conditions: { setPieces: sets.pieces }, polarities: null, posture: !!x.posture, builtIn: stance, noStance: !stance && !stanceClass } };
}
// (The planner's context without what is ticked on the Warframe bench, and without the player's Focus on a friend's.)
function loPanelFrameCtx(frame) {
  return Object.assign(framePlannerCtx(frame), { damageBuffs: null, critArcanes: null }, loPanelFriend() ? { focusEffects: [] } : {});
}
// The Warframe, or its other body (body: { x, thing }): Sevagoth's Shadow, the second brother of a pair.
const LO_PANEL_FRAME_ROWS = [['health', 'Health', ''], ['shield', 'Shields', ''], ['armor', 'Armour', ''], ['energy', 'Energy', ''], ['sprint', 'Sprint speed', ''], ['effective', 'Effective health', ''],
  ['strength', 'Ability Strength', '%'], ['duration', 'Ability Duration', '%'], ['range', 'Ability Range', '%'], ['efficiency', 'Ability Efficiency', '%'], ['castSpeed', 'Casting speed', '%']];
function loPanelWorkFrame(idx, fr, body) {
  if (!fr) return null;
  const F = PantheonFramePlanner, bodies = (wiki.abilities.frames[fr.frame.name] || {}).bodies;
  let base = fr.frame, st = fr.st, build = fr.build;
  if (body) {
    const e = forgeList('ExportWarframes').find(z => z.uniqueName === body.x.id), row = e ? PantheonFrameStats.forRow(Object.assign({}, e, { productCategory: 'Suits' })) : null, cfg = forgeLoadoutCfgOf(body.thing);
    if (!row) return null;
    st = frameExtraEmpty();
    if (cfg) frameForgeCarriedConfig(idx, body.x, cfg, bodies, st);
    base = { name: body.x.name, id: body.x.id, base: row };
    build = loPanelFrameBuild(idx, st, fr.who.shards, bodies ? fr.build.aura : null);
  } else if (Array.isArray(bodies) && bodies.length === 2) {
    // (Two brothers: the other one's aura acts on this one too.)
    const bro = forgeLoadoutBrother(), his = bro && bro.slot ? forgeLoadoutCfgOf(forgeLoadoutThing(bro.slot)) : null, hisAura = his && [his.aura].concat(his.extra || []).find(s => s && idx.auraById.get(s.type));
    if (hisAura) build.aura2 = { mod: idx.auraById.get(hisAura.type), rank: Number(hisAura.rank) || 0 };
  }
  const ctx = loPanelFrameCtx(base), d = F.measure(ctx, build).detail, on = F.allOn(ctx, build);
  const s0 = Object.assign({}, d.frameStats.stats, d.abilityStats.stats, { effective: d.survival.effectiveHealth, castSpeed: d.abilityStats.castSpeed || 1 });
  const s1 = Object.assign({}, on.frameStats.stats, on.abilityStats.stats, { castSpeed: on.abilityStats.castSpeed || 1 });
  const sm = d.survival.shieldMods || {}, sv = PantheonSurvival.evaluate(on.frameStats.stats, d.survival.parts, { frame: base.name, catalyzing: d.survival.gate.catalyzing, rechargeBonus: sm.rechargeBonus, delayReduction: sm.delayReduction });
  s1.effective = sv.effectiveHealth;
  const rows = LO_PANEL_FRAME_ROWS.map(([key, label, unit]) => ({ key, label, unit, value: (Number(s0[key]) || 0) * (unit === '%' ? 100 : 1), full: (Number(s1[key]) || 0) * (unit === '%' ? 100 : 1) }));
  const focus = (ctx.focusEffects || []).filter(e => e && e.target !== 'weapon');
  return { kind: 'frame', rows, st, shards: build.shards, base, body: !!body, buffs: [], notes: [], turnedOn: on.turnedOn, focus,
    withoutFocus: id => { const c = Object.assign({}, ctx, { focusEffects: ctx.focusEffects.filter(e => e.id !== id) }), z = F.allOn(c, build), v = Object.assign({}, z.frameStats.stats, z.abilityStats.stats, { castSpeed: z.abilityStats.castSpeed || 1 });
      const e = PantheonSurvival.evaluate(z.frameStats.stats, d.survival.parts, { frame: base.name, catalyzing: d.survival.gate.catalyzing, rechargeBonus: sm.rechargeBonus, delayReduction: sm.delayReduction }).effectiveHealth;
      return rows.map(r => Object.assign({}, r, { full: (Number(r.key === 'effective' ? e : v[r.key]) || 0) * (r.unit === '%' ? 100 : 1) })); } };
}
// A companion (its Link mods take a share of the Warframe's numbers), an Archwing or a Necramech.
function loPanelWorkGear(idx, thing, c, x) {
  if (!c || c.noNumbers) return null;
  const C = PantheonCompanion, cfg = forgeLoadoutCfgOf(thing) || { mods: [] };
  let mods = (cfg.mods || []).concat(cfg.extra || [], [cfg.exilus, cfg.aura]).filter(Boolean);
  if (x) { const st = frameExtraEmpty(); frameForgeCarriedConfig(idx, x, cfg, null, st); mods = st.mods.map(s => s && { type: s.id, rank: s.rank }); }
  const slots = mods.map(s => { const m = s && idx.modById.get(s.type); return m ? { mod: m, rank: Math.min(Number(s.rank) || 0, PantheonBlocks.maxRank(m)) } : null; });
  forgeLoadoutBuffCache.key = '';
  forgeLoadoutAbilityBuffs(idx);   // works the Warframe out, which also keeps its health, shields and armour
  const link = thing.slot === 'companion' || x ? forgeLoadoutBuffCache.frame : null, r = C.evaluate(c, slots, link);
  const rows = Object.keys(r.stats).map(k => ({ key: k, label: r.stats[k].label, unit: '', value: r.stats[k].value, full: null, base: r.stats[k].base }));
  if (r.regen) rows.push({ key: 'regen', label: 'Health a second', unit: '', value: r.regen, full: null });
  if (r.overguard) rows.push({ key: 'overguard', label: 'Overguard, up to', unit: '', value: r.overguard, full: null });
  if (r.ability) for (const k of ['strength', 'duration', 'range', 'efficiency']) rows.push({ key: 'ability-' + k, label: 'Ability ' + k.charAt(0).toUpperCase() + k.slice(1), unit: '%', value: r.ability.values[k] * 100, full: null });
  return { kind: 'gear', rows, slots, other: r.other || [], buffs: [], notes: [],
    links: link ? Object.keys(r.stats).filter(k => r.stats[k].link > 0).map(k => ({ label: r.stats[k].label, amount: r.stats[k].link, share: r.stats[k].linkShare, of: Number(link[k]) || 0 })) : [] };
}

// ---- What the rest of the loadout adds -----------------------------------------------------------------------------
// The other parts that can change the item in `slot`, for loPanelAdds: [{ slot, from (the item it is on), parts }].
function loPanelOthers(idx, slot, now) {
  const out = [], P = PantheonLoadoutAdds, thing = s => forgeLoadoutThing(s), vehicle = /^(archwing|necramech|kdrive|parazon|companionClaws)/.test(slot);
  const fr = slot === 'frame' || vehicle || slot === 'companionWeapon' ? null : thing('frame'), who = forgeLoadoutWearer(fr);
  if (who) {
    const cfg = forgeLoadoutCfgOf(fr), parts = P.partsOf('frame', cfg);
    who.shards.forEach((s, i) => { if (s && s.colour) parts.push({ slot: 'frame', where: 'shards', at: i, shard: s }); });
    out.push({ slot: 'frame', name: fr.name, picture: fr.picture, cfg, shards: who.shards, parts });
  }
  if (now.kind !== 'weapon' || vehicle) return out;
  // The other gear: a set mod counts for the set wherever it is, and a few mods give another weapon something.
  const mine = new Set((now.build.mods || []).concat([now.build.exilus]).map(s => s && s.mod && s.mod.modSet).filter(Boolean)), gives = new Set((forgeLoadoutGiftsNow(idx, slot, now) || []).map(g => g.name));
  for (const other of PantheonLoadout.SET_SLOTS) {
    if (other === slot || other === 'frame' || (PantheonLoadout.EXALTED.includes(slot) && other !== 'companion')) continue;   // (setPieces: what counts for an exalted weapon)
    const t = thing(other), cfg = t && forgeLoadoutCfgOf(t);
    if (!cfg) continue;
    const parts = P.partsOf(other, cfg).filter(p => { const m = idx.modById.get(p.type); return m && ((m.modSet && mine.has(m.modSet)) || gives.has(m.name)); });
    if (parts.length) out.push({ slot: other, name: t.name, picture: t.picture, cfg, shards: null, parts });
  }
  return out;
}
function forgeLoadoutGiftsNow(idx, slot, now) {
  if (!['primary', 'secondary', 'melee', 'archgun'].includes(slot)) return [];
  const held = forge.weaponId;
  forge.weaponId = now.w.uniqueName;
  try { return forgeLoadoutGifts(idx, slot); } catch (e) { return []; } finally { forge.weaponId = held; }
}
// Every part that changes the item, with what it adds: { groups: [{ name, picture, slot, parts: [{ part, changes }] }],
// buffs: [{ buff, changes }] (each as if ticked), focus: [{ effect, changes }] }.
function loPanelAdds(idx, lo, slot, view, now) {
  const P = PantheonLoadoutAdds;
  // (of: the number with the part, for a gain as a share.)
  const diff = (rows, less) => { const of = new Map(rows.map(r => [r.key, r.full == null ? r.value : r.full])); return P.fold(P.changes(rows, less), rows).map(c => Object.assign(c, { of: of.get(c.key) || 0 })); };
  const again = (lo2, v) => loPanelWith(lo2, () => { const r = loPanelWork(idx, slot, v || view); return r ? r.rows : null; });
  const groups = [];
  for (const g of loPanelWith(lo, () => loPanelOthers(idx, slot, now))) {
    const parts = [];
    for (const part of g.parts) {
      const less = again(P.without(lo, g.cfg, part, g.shards)), changes = less ? diff(now.rows, less) : [];
      if (changes.length) parts.push({ part, changes });
    }
    // (A companion's Link mods take a share of the Warframe's own numbers too, with no part on it that gives them.)
    const links = g.slot === 'frame' && now.links ? now.links : [];
    if (parts.length || links.length) groups.push(Object.assign({}, g, { links, parts: P.order(parts) }));
  }
  const buffs = now.buffs.map(b => {
    const k = loPanelBuffKey(b), other = again(lo, Object.assign({}, view, { buffs: Object.assign({}, view.buffs, { [k]: !b.on }) }));
    return { buff: b, changes: other ? (b.on ? diff(now.rows, other) : diff(other, now.rows)) : [] };
  });
  const focus = (now.focus || []).map(e => ({ effect: e, changes: diff(now.rows, now.withoutFocus(e.id)) })).filter(x => x.changes.length);
  return { groups, buffs, focus };
}

// The figures of a shared loadout's items for its card (PantheonCards.withFigures): { slot: { n, r, p } }. The posts page
// shows them, as it can't work a build out. l: the card opened (PantheonCards.loadout); lo: the loadout it gives, so only
// what is on the card is counted. The wiki tables must be here.
function loPanelFigures(l, lo) {
  const idx = buildForgeIndex(), out = {}, view = { buffs: {}, points: {}, mode: 0 };
  const key = (k, melee) => { const m = /^(\d+)\|(.+)$/.exec(k); return !m ? { shield: 'shields', fireRate: melee ? 'attackSpeed' : 'fireRate' }[k] || k.replace(/^ability-/, '') : m[2] === 'total' ? 'a' + m[1] : m[1] === '0' && /^type\|/.test(m[2]) ? m[2].slice(5) : ''; };
  for (const s of l.slots) {
    try {
      const now = loPanelWith(lo, () => loPanelWork(idx, s.slot, view));
      if (!now) continue;
      const melee = now.kind === 'weapon' && PantheonWeapon.isMelee(now.w), adds = loPanelAdds(idx, lo, s.slot, view, Object.assign({}, now, { buffs: [] })), p = [];
      for (const g of adds.groups) {
        const from = l.slots.find(x => x.slot === g.slot);
        for (const k of g.links || []) p.push([g.slot, -1, { Health: 'health', Shields: 'shields', Armour: 'armor' }[k.label] || '', k.amount]);
        for (const x of g.parts) { const at = from ? from.mods.findIndex(m => m.id === x.part.type) : -1, c = x.changes.find(z => /\|total$/.test(z.key)) || x.changes[0]; if (at >= 0) p.push([g.slot, at, c.every || key(c.key, melee), c.arsenal, c.allOn]); }
      }
      const mode = now.kind === 'weapon' ? now.modes.find(m => m.index === 0) || now.modes[0] : null;
      out[s.slot] = { n: mode ? mode.attacks.map(a => a.name) : [], r: now.rows.map(r => [key(r.key, melee), r.value, r.full == null ? r.value : r.full]).filter(r => r[0]), p };
    } catch (e) { /* this item goes without figures */ }
  }
  return out;
}

// ---- Drawing -------------------------------------------------------------------------------------------------------
// A gain as the page says it: "+13.2%", "−0.4×".
function loPanelAmount(v, unit) { return (v < 0 ? '\u2212' : '+') + fmt(Math.abs(v), unit === 'x' ? 2 : Math.abs(v) >= 100 ? 0 : 1) + (unit === 'x' ? '\u00d7' : unit); }
function loPanelChange(c) {
  // (A damage gain also as a share of what the item does without the part.)
  const was = c.of - c.allOn, share = /\|total$/.test(c.key) && was > 0 && c.of > 0 ? ' (' + loPanelAmount(c.allOn / was * 100, '%') + ')' : '';
  const same = Math.abs(c.arsenal - c.allOn) <= Math.max(0.05, Math.abs(c.allOn) * 5e-4);
  return el('li', {}, el('span', { class: 'lp-what' }, c.type && c.allOn > 0 ? c.label + ' damage' : c.label), same ? el('span', { class: 'lp-by' }, loPanelAmount(c.allOn, c.unit) + share)
    : el('span', { class: 'lp-by' }, c.arsenal ? el('span', {}, loPanelAmount(c.arsenal, c.unit)) : null, el('span', { class: 'lp-on' }, loPanelAmount(c.allOn, c.unit) + share + ' all on')));
}
// The rows of one part: the first four, the rest behind "and 3 more".
function loPanelChanges(list) {
  if (!list.length) return el('p', { class: 'dim lp-none' }, 'Changes none of these numbers.');
  const first = list.slice(0, 4), rest = list.slice(4);
  return el('div', {}, el('ul', { class: 'lp-changes' }, ...first.map(loPanelChange)), rest.length ? el('details', {}, el('summary', {}, 'and ' + rest.length + ' more'), el('ul', { class: 'lp-changes' }, ...rest.map(loPanelChange))) : null);
}
function loPanelPart(idx, p) {
  const part = p.part, m = part.shard ? null : idx.modById.get(part.type) || idx.auraById.get(part.type) || idx.arcaneById.get(part.type) || idx.stanceById.get(part.type);
  const name = part.shard ? PantheonBlocks.shardName(part.shard) : m ? m.name : PantheonLabels.name(part.type);
  const what = part.shard ? 'Archon shard' : idx.arcaneById.get(part.type) ? 'Arcane' : idx.auraById.get(part.type) ? 'Aura' : m && m.modSet && part.slot !== 'frame' ? forgeLoadoutSetName(m.modSet) + ' set mod' : 'Mod';
  const pic = part.shard ? shardPicture(part.shard, 's') : itemPicture(part.type, 's', '');
  const row = el('div', { class: 'lp-part', 'data-lp-part': name }, el('div', { class: 'lp-part-head' }, pic, el('b', {}, name), el('span', { class: 'dim' }, what + (part.shard ? '' : ' \u00b7 rank ' + part.rank))), loPanelChanges(p.changes));
  if (m && idx.modById.get(part.type)) modGrows(row.firstChild, m, Math.min(part.rank, PantheonBlocks.maxRank(m)));
  return row;
}
// The side: every other part of the loadout that changes the item, grouped by what it is on.
function loPanelSide(idx, now, adds, view, redraw) {
  const parts = [el('h3', {}, 'From the rest of the loadout')], groups = adds.groups;
  for (const g of groups) {
    const strength = g.slot === 'frame' && now.strength != null ? el('span', { class: 'dim' }, 'Ability Strength ' + Math.round(now.strength * 100) + '%') : null;
    parts.push(el('section', { class: 'lp-group', 'data-lp-group': g.slot }, el('div', { class: 'lp-group-head' }, itemPicture(g.picture, 'm', ''), el('div', { class: 'no-names' }, el('span', { class: 'lo-slot-label' }, PantheonLoadout.SLOT_LABEL[g.slot]), el('b', {}, g.name), strength)),
      (g.links || []).length ? el('div', { class: 'lp-part', 'data-lp-links': String(g.links.length) }, el('div', { class: 'lp-part-head' }, el('b', {}, 'Its own numbers'), el('span', { class: 'dim' }, 'through the Link mods')),
        el('ul', { class: 'lp-changes' }, ...g.links.map(l => el('li', {}, el('span', { class: 'lp-what' }, l.label + ': ' + Math.round(l.share * 100) + '% of ' + fmt(l.of, 0)), el('span', { class: 'lp-by' }, loPanelAmount(l.amount, '')))))) : null,
      ...g.parts.map(p => loPanelPart(idx, p))));
  }
  if (adds.focus.length) parts.push(el('section', { class: 'lp-group', 'data-lp-group': 'focus' }, el('div', { class: 'lp-group-head' }, el('div', {}, el('span', { class: 'lo-slot-label' }, 'Focus school'), el('b', {}, frameFocusSchool()))),
    ...adds.focus.map(x => el('div', { class: 'lp-part' }, el('div', { class: 'lp-part-head' }, el('b', {}, x.effect.name)), loPanelChanges(x.changes)))));
  if (adds.gifts) parts.push(adds.gifts);
  if (adds.buffs.length) parts.push(el('section', { class: 'lp-group', 'data-lp-group': 'buffs' }, el('div', { class: 'lp-group-head' }, el('div', {}, el('span', { class: 'lo-slot-label' }, 'Abilities and Focus'), el('b', {}, 'Buffs while they are up'))),
    el('p', { class: 'dim' }, 'Tick one to count it in the numbers. The figure is what it adds.'),
    ...adds.buffs.map(({ buff: b, changes }) => { const k = loPanelBuffKey(b);
      return el('div', { class: 'lp-part', 'data-lp-buff': b.ability }, el('label', { class: 'lp-buff' }, el('input', { type: 'checkbox', checked: b.on ? 'checked' : null, onchange: () => { view.buffs = Object.assign({}, view.buffs, { [k]: !b.on }); redraw(); } }), el('span', {}, forgeLoadoutBuffText(b))),
        forgeBuffPointPick(b, id => { view.points = Object.assign({}, view.points, { [k]: id }); redraw(); }), loPanelChanges(changes)); })));
  if (parts.length === 1) parts.push(el('p', { class: 'dim' }, 'Nothing else in this loadout changes these numbers.'));
  else if (groups.length || adds.focus.length) parts.push(el('p', { class: 'dim' }, 'Each figure is the difference when only that part is taken away, so they don\'t add up to one total.' + (groups.some(g => g.parts.some(p => p.changes.some(c => Math.abs(c.arsenal - c.allOn) > 0.05))) ? ' "All on" is with every condition met.' : '')));
  return el('aside', { class: 'lp-side', 'aria-label': 'From the rest of the loadout' }, ...parts);
}
// A table of rows like the benches' (a Warframe, a companion): Arsenal and, where it differs, All on.
function loPanelTable(rows, two) {
  const text = r => v => fmt(v, r.key === 'sprint' ? 2 : r.unit === '%' ? 0 : 0) + (r.unit === '%' ? '%' : '');
  const table = el('table', { class: 'bench-table' });
  if (two) table.append(el('tr', { class: 'bench-cols' }, el('th', {}, ''), el('th', {}, 'Arsenal'), el('th', {}, 'All on')));
  for (const r of rows) { const t = text(r), same = r.full == null || t(r.full) === t(r.value);
    table.append(el('tr', {}, el('td', {}, r.label), el('td', {}, t(r.value)), two ? el('td', { class: 'bench-full' + (same ? ' bench-same' : '') }, t(r.full == null ? r.value : r.full)) : null)); }
  return table;
}
// The mods, arcanes and shards in the slots they are in.
function loPanelGrid(idx, thing, now) {
  const at = (s, byId, pol) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank, polarity: pol || '' } : pol ? { polarity: pol } : null; };
  const arcane = s => { const a = s && idx.arcaneById.get(s.id); return a ? { arcane: a, rank: s.rank } : null; };
  const pols = list => list.map(s => { const m = s && idx.modById.get(s.id); return m ? m.polarity || '' : null; });
  if (now.kind === 'frame') {
    const st = now.st, P = frameSlotPolarities(now.base.id, thing.own, pols(st.mods)), two = !now.body && !!st.aurab;
    return buildGrid({ kind: 'warframe', width: 140, auras: two ? 2 : undefined, aura: at(st.aura, idx.auraById, P.aura), aurab: two ? at(st.aurab, idx.auraById) : null, exilus: at(st.exilus, idx.modById, P.exilus),
      mods: st.mods.map((s, i) => at(s, idx.modById, P.mods[i])), arcanes: [0, 1].map(i => arcane((st.arcanes || [])[i])), shards: now.shards.length ? now.shards : [] });
  }
  if (now.kind === 'gear') {
    const list = now.slots.slice(); while (list.length < 8 || list.length % 4) list.push(null);
    return el('div', { class: 'lo-mods lp-gear-mods' }, ...list.map(s => (s ? modGrows(modCard(s.mod, s.rank, { compact: true, width: 118 }), s.mod, s.rank) : el('span', { class: 'lo-mod-hole', 'aria-label': 'empty slot' }))));
  }
  const g = now.grid, w = now.w, melee = w.productCategory === 'Melee', arch = w.productCategory === 'SpaceGuns', archmelee = w.productCategory === 'SpaceMelee', P = g.polarities || weaponSlotPolarities(w, pols(g.mods));
  const mod = (s, pol) => {
    if (!s || !s.riven) return at(s, idx.modById, pol);
    const t = forgeRivenType(idx, w), r = g.riven, made = r && t ? PantheonRiven.toMod(r.stats, t.upgradeEntries) : null, words = made && made.levelStats && made.levelStats[0] ? made.levelStats[0].stats : ['A Riven mod'];
    return t ? { mod: Object.assign({}, t, { polarity: (r && r.polarity) || '', baseDrain: typeof t.baseDrain === 'number' ? t.baseDrain : 10 }), rank: r ? r.rank : 0, polarity: pol, name: w.name + ' Riven', text: words } : null;
  };
  const n = PantheonWeapon.arcaneSlotCount(w), stance = g.builtIn ? frameBuiltInStanceSlot(g.builtIn, P.stance) : at(g.stance, idx.stanceById, P.stance);
  return buildGrid({ kind: melee ? 'melee' : archmelee ? 'plain' : 'gun', width: 140, sets: idx.modSets, setPieces: (g.conditions || {}).setPieces, warnings: now.warnings || {}, noStance: !!g.noStance, noExilus: arch || archmelee || !!g.posture,
    stance: melee && !g.noStance ? stance : null, exilus: arch || archmelee || g.posture ? null : at(g.exilus, idx.modById, P.exilus), mods: Array.from({ length: 8 }, (_, i) => mod(g.mods[i], P.mods[i])),
    arcanes: g.posture ? [] : [arcane(g.arcane), arcane(g.arcane2)].slice(0, Math.max(1, n)), labels: arch ? { arcane0: 'Primary', arcane1: 'Secondary' } : null });
}
// The numbers, left of the mods.
function loPanelStats(now, view, redraw) {
  if (now.kind === 'weapon') return weaponStatsBox(now.w, now.build, view, redraw, now.notes, now.more);
  const box = el('div', { class: 'bench-stats' }, el('div', { class: 'bench-heading' }, now.kind === 'frame' ? 'WARFRAME' : 'STATS'), loPanelTable(now.rows, now.kind === 'frame'));
  if (now.kind === 'frame') box.append(el('p', { class: 'dim bench-note' }, now.turnedOn.length ? '"All on" counts: ' + now.turnedOn.join(', ') + '.' : 'Nothing on it is conditional, so "All on" is the same.'));
  if (now.kind === 'gear' && now.other.length) box.append(el('p', { class: 'dim bench-note' }, 'Not in these numbers: ' + now.other.map(o => o.mod).join(', ') + '.'));
  return box;
}

// Opens the panel. lo: the loadout; slot: which item; opt: { buttons: the buttons beside its name (made with the slot and
// the window's close function), friend: whose loadout it is, in words }.
async function loadoutPanelOpen(lo, slot, opt) {
  const o = opt || {}, view = { buffs: {}, points: {}, mode: 0 };
  const win = socialWindow('Loadout item'), body = el('div', { class: 'lp' }, el('p', { class: 'dim', role: 'status' }, 'Working it out\u2026'));
  win.dlg.classList.add('lo-panel');
  win.box.querySelector('h2').classList.add('no-names');
  win.box.append(body);
  try { if (typeof wiki === 'undefined' || !wiki) await loadWiki(); } catch (e) { /* the panel says what is missing */ }
  if (!win.dlg.isConnected) return win;
  lo = forgeLoadoutCarried(lo);
  const idx = buildForgeIndex(), slots = ['frame'].concat(PantheonLoadout.EXALTED, ['primary', 'secondary', 'melee', 'archgun', 'companion', 'companionWeapon', 'companionClaws', 'archwing', 'archwingGun', 'archwingMelee', 'necramech', 'necramechGun', 'necramechExalted']);
  let turn = 0;
  const draw = () => {
    const my = ++turn, thing = loPanelWith(lo, () => forgeLoadoutThing(slot));
    if (!thing) { win.close(); return; }
    const here = loPanelWith(lo, () => slots.map(s => ({ s, t: forgeLoadoutThing(s), bro: s === 'frame' || PantheonLoadout.EXALTED.includes(s) ? forgeLoadoutBrother() : null })).filter(x => x.t).map(x => ({ slot: x.s, picture: x.t.picture, name: forgeLoadoutShownName(x.s, x.t, x.bro), label: forgeLoadoutLabel(x.s, x.bro) })));
    const me = here.find(h => h.slot === slot), cfg = loPanelWith(lo, () => forgeLoadoutCfgOf(thing));
    win.dlg.setAttribute('aria-label', me.name); win.box.querySelector('h2').textContent = me.name;
    // The loadout's other items, one press away.
    const tabs = el('div', { class: 'lp-items no-names', role: 'group', 'aria-label': 'Items of the loadout' }, ...here.map(h => el('button', { class: 'lp-item', type: 'button', 'aria-pressed': String(h.slot === slot), 'data-lp-slot': h.slot, onclick: () => { slot = h.slot; view.mode = 0; draw(); } }, itemPicture(h.picture, 's', ''), el('span', {}, h.name))));
    const facts = [me.label, thing.own && thing.own.rank != null ? 'Rank ' + thing.own.rank : '', cfg ? (cfg.fromLink ? (o.friend ? '' : 'mods from a link or a friend') : 'config ' + (CONFIG_LETTERS[cfg.config] || cfg.config + 1) + (cfg.name ? ' \u201c' + cfg.name + '\u201d' : '')) : 'nothing fitted', o.friend || (lo.name ? 'in \u201c' + lo.name + '\u201d' : '')].filter(Boolean);
    let now = null;
    try { now = loPanelWith(lo, () => loPanelWork(idx, slot, view)); } catch (e) { now = null; }
    const side = el('aside', { class: 'lp-side' }, el('h3', {}, 'From the rest of the loadout'), el('p', { class: 'dim', role: 'status' }, 'Working it out\u2026'));
    const main = now ? el('div', { class: 'lp-body' }, loPanelStats(now, view, draw), el('div', { class: 'lp-mods' }, loPanelGrid(idx, thing, now)), side)
      : el('div', { class: 'lp-body lp-plain' }, el('div', { class: 'lp-mods' }, el('p', { class: 'dim' }, 'Pantheon has no numbers for this one: what is fitted is shown.'), ...(cfg ? loPanelWith(lo, () => forgeLoadoutMods(idx, cfg)).filter(Boolean) : [])));
    const buttons = o.buttons ? o.buttons(slot, win.close) : [];
    body.replaceChildren(...[tabs, el('div', { class: 'lp-head' }, itemPicture(thing.picture, 'm', ''), el('p', { class: 'dim' }, facts.join(' \u00b7 ')), buttons.length ? el('div', { class: 'row-actions' }, ...buttons) : null), main,
      o.friend ? el('p', { class: 'dim' }, 'A shared loadout carries no Archon shards, no Riven mods and no Focus ways, so they are not counted here.') : null].filter(Boolean));
    if (!now) return;
    // What the others add takes as many calculations as there are parts: after the item itself is on the screen.
    setTimeout(() => {
      if (my !== turn || !win.dlg.isConnected) return;
      let filled;
      try {
        const adds = loPanelAdds(idx, lo, slot, view, now);
        adds.gifts = slot === 'frame' ? loPanelWith(lo, () => forgeLoadoutGiftsBox(idx, thing.frame.id)) : null;
        filled = loPanelSide(idx, now, adds, view, draw);
      } catch (e) { filled = el('aside', { class: 'lp-side' }, el('h3', {}, 'From the rest of the loadout'), el('p', { class: 'dim', role: 'status' }, 'This could not be worked out.')); }
      side.replaceWith(filled);
    }, 30);
  };
  draw();
  return win;
}
