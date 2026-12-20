// Pantheon engine: how a Warframe build survives (plan 20 step 2b, session s42). Pure functions, no file or network
// access. Rules from the WARFRAME Wiki (CC BY-NC-SA 3.0), pages read 2026-11-25:
//   Armor:            damage reduction = armour / (armour + 300), on health only; no cap for Tenno.
//   Health (EHP):     effective health = health x (armour + 300) / 300; effective shields = shields x 2 ("shields have a
//                     general 50% damage reduction"); EHP = (effective health + effective shields) / (1 - net damage
//                     reduction), the net being every other reduction (abilities, mods), stacked multiplicatively.
//   Damage Reduction: every source, armour included, stacks multiplicatively; pure reduction covers health and
//                     shields, not Overguard; damage redirection (Link, Warding Halo) also covers Overguard.
//   Overguard:        not reduced by armour or pure reduction; 0.5 s invulnerable when it breaks.
//   Shield:           shield gate t = S/180 + 1/3 (S < 53), (S/350)^0.65 + 1/3 (53-1150), 2.5 s past 1150 (S = max
//                     shields refilled since the last gate); Hildryn (and Haven) 3.5 s; Catalyzing Shields 1.33 s; Grenade
//                     Fan doubles it; any shield restored during the gate ends it. Recharge (15 + 5% of max) x (1 + bonus)
//                     a second, after 1 s (partial) or 4 s (from empty) without a hit; delay reduction capped at 80%.
//                     Overshields up to 1,200 (Harrow +1,200).
//   Mesmer Skin:      charges 3 / 4 / 5 / 6 x Strength, rounded up; each stops a hit and gives 1 s of invulnerability.
//   Oberon passive:   Health Orbs give up to 3 charges that block a hit each, 0.25 s invulnerable (0.5 s on the last).
// What the game does not publish (how often enemies hit you) is a setting, BASELINE.hitsPerSecond, said in layer 3:
// survival is compared between builds, not predicted.
'use strict';

(function (global) {
  const RULES = {
    armorK: 300, shieldFactor: 2, overshieldCap: 1200, harrowOvershieldCap: 2400, overguardGate: 0.5,
    recharge: { base: 15, perMax: 0.05, delayPartial: 1, delayDepleted: 4, delayReductionCap: 0.8 },
    gate: { hildryn: 3.5, catalyzing: 1.33, max: 2.5, at: 1150 },
    mesmerInvulnerable: 1, oberonCharges: 3, omamoriCharms: { own: 10.5, helminth: 15 }
  };
  const BASELINE = { hitsPerSecond: 2 };

  const pct = v => (v == null ? 0 : Number(v) / 100);
  function armorReduction(armor) { const a = Math.max(0, Number(armor) || 0); return a / (a + RULES.armorK); }
  // Several reductions together: 1 - (1 - a)(1 - b)...
  function combine(list) { return 1 - (list || []).reduce((m, x) => m * (1 - Math.max(0, Math.min(1, Number(x) || 0))), 1); }
  // Seconds of invulnerability when shields break. opts: { hildryn, catalyzing, grenadeFan }.
  function shieldGate(shield, opts) {
    const o = opts || {}, s = Math.max(0, Number(shield) || 0);
    if (!s && !o.hildryn) return 0;
    let t = o.hildryn ? RULES.gate.hildryn : o.catalyzing ? RULES.gate.catalyzing : s < 53 ? s / 180 + 1 / 3 : s <= RULES.gate.at ? Math.pow(s / 350, 0.65) + 1 / 3 : RULES.gate.max;
    if (o.grenadeFan) t *= 2;
    return t;
  }
  // Natural shield recharge: { perSecond, fullSeconds, delay (from empty, s) }. bonus: +120% = 1.2; delayReduction 0-0.8.
  function shieldRecharge(shield, bonus, delayReduction) {
    const s = Math.max(0, Number(shield) || 0), r = RULES.recharge;
    const perSecond = s ? (r.base + r.perMax * s) * (1 + (Number(bonus) || 0)) : 0;
    const cut = Math.min(r.delayReductionCap, Math.max(0, Number(delayReduction) || 0));
    return { perSecond, fullSeconds: perSecond ? s / perSecond : 0, delay: r.delayDepleted * (1 - cut), delayPartial: r.delayPartial * (1 - cut) };
  }

  // What a build's mods and arcanes do to the shields' recharge and gate, read from DE's text at each one's rank
  // ("+90% Shield Recharge", "-45% Shield Recharge Delay", Catalyzing Shields' gate). list: [{ mod or arcane, rank }].
  // Returns { rechargeBonus (1.5 = +150%), delayReduction (0.75 = -75%; the game stops at 80%), catalyzing, sources:
  // [{ name, recharge, delay }] }. Text with a trigger ("On ...:") is left out: it is not always on.
  function shieldMods(list) {
    const out = { rechargeBonus: 0, delayReduction: 0, catalyzing: false, sources: [] };
    for (const x of list || []) {
      const e = x && (x.mod || x.arcane);
      const levels = (e && e.levelStats) || [];
      if (!levels.length) continue;
      const at = levels[Math.max(0, Math.min(levels.length - 1, Math.round(Number(x.rank) || 0)))];
      let recharge = 0, delay = 0;
      for (const raw of (at && at.stats) || []) {
        const line = String(raw || '').replace(/<[^>]+>/g, '');
        if (/^\s*On |:\s*[\r\n]/.test(line)) continue;
        const r = /([+-]\d+(?:\.\d+)?)% Shield Recharge(?! Delay)/.exec(line), d = /-(\d+(?:\.\d+)?)% Shield Recharge Delay/.exec(line);
        if (r) recharge += Number(r[1]) / 100;
        if (d) delay += Number(d[1]) / 100;
      }
      if (/^Catalyzing Shields$/.test(e.name || '')) out.catalyzing = true;
      if (recharge || delay) { out.rechargeBonus += recharge; out.delayReduction += delay; out.sources.push({ name: e.name, recharge, delay }); }
    }
    out.delayReduction = Math.min(RULES.recharge.delayReductionCap, out.delayReduction);
    return out;
  }

  // ---- What a kit gives to survival, from the wiki ability table ----
  // Rows read by label (scaled by the build's ability stats, capped by the ability rules): damage reduction and its cap,
  // damage redirection, Overguard and its cap, invulnerability seconds, Mesmer Skin's charges. Returns { reduction:
  // [{ name, value, cap, note }], redirection, overguard: [{ name, amount, cap }], pools: [{ name, amount, share }],
  // invulnerable: [{ name, seconds }], blocks: [{ name, hits, invulnerable, note }] }; values are fractions (0.75) and
  // apply while the ability is up (how often it is up is step 2d's question).
  const SKIP_REDUCTION = /cap|minimum|starting|per kill|per assist|dodge|enemy|enemies/i;
  function kitParts(table, frame, abilityStats, opts) {
    const o = opts || {}, t = table || {}, A = t.abilities || {}, F = (t.frames || {})[frame] || {};
    const Ab = global.PantheonAbilities;
    const out = { reduction: [], redirection: [], overguard: [], pools: [], invulnerable: [], blocks: [] };
    const names = (F.abilities || []).slice();
    if (o.helminth && o.helminth.ability) names[Math.max(1, Math.min(4, Number(o.helminth.slot) || 1)) - 1] = o.helminth.ability;
    const skip = new Set(o.skip || []);
    for (const [slotAt, name] of names.entries()) {
      const a = A[name];
      if (!a || skip.has(name)) continue;
      const helminth = !!(o.helminth && o.helminth.ability === name && a.frame !== frame);
      const ab = Object.assign({ name }, a);
      // (s57) A bonus for one ability only (Precision Intensify: the 4th, o.byKey from buildStats) counts for that slot.
      const own = o.byKey && o.byKey[slotAt + 1] && Ab && Ab.statsForKey ? Ab.statsForKey({ stats: abilityStats, byKey: o.byKey }, slotAt + 1) : abilityStats;
      const res = Ab && Ab.withRules ? Ab.withRules(ab, o.rank == null ? 3 : o.rank, own, { helminth, conditions: Object.assign({ armor: o.armor }, (o.conditions || {})[name] || {}) }) : { rows: [], extra: [] };
      const rows = res.rows || [], extra = res.extra || [];
      const top = r => (Array.isArray(r.values) && r.values.length ? Math.max(...r.values) : r.valueMax != null ? r.valueMax : r.value);
      const capOf = re => { const cs = rows.filter(r => re.test(r.label) && /cap|^max(imum)? damage reduction$/i.test(r.label)).map(top).filter(v => v != null); return cs.length ? Math.max(...cs) / 100 : null; };
      // Damage reduction.
      for (const r of rows) {
        const l = r.label || '';
        if (!/damage reduction/i.test(l) || /^max(imum)? damage reduction$/i.test(l) && !r.scalesWith) continue;
        if (SKIP_REDUCTION.test(l) && !/^maximum damage reduction$/i.test(l)) continue;
        const cap = capOf(/damage reduction/i);
        // A row with a low and a high case (Kinetic Plating's empty and full battery, Immolation's heat) counts the low
        // one; the high one is said.
        let value = Array.isArray(r.values) && r.values.length ? top(r) : r.value, note = r.valueMax != null && r.valueMax !== r.value ? 'up to ' + Math.round(Math.min(r.valueMax, (cap == null ? 1 : cap) * 100)) + '% at its best' : '';
        // Per dagger (Desolate Hands: one per charge) or per particle (Null Star): every one up, held to the cap.
        if (/per (dagger|particle)/i.test(l)) {
          const count = rows.find(x => /^(number of )?(charges|particles)$/i.test(x.label || ''));
          value = count && count.value != null ? value * Math.ceil(count.value - 1e-9) : cap != null ? cap * 100 : value;
          note = 'with every ' + (/dagger/.test(l) ? 'dagger' : 'particle') + ' up';
        }
        if (/^maximum damage reduction$/i.test(l)) note = 'once fully built up';
        if (/^initial/i.test(l)) note = 'when cast; grows with kills';
        if (Array.isArray(r.values) && r.values.length > 1) note = note || 'at most';
        if (value == null) continue;
        const v = Math.min(pct(value), cap == null ? 1 : cap);
        out.reduction.push({ name, value: v, uncapped: pct(r.uncapped != null && !/per (dagger|particle)/i.test(l) ? r.uncapped : value), cap, note });
      }
      // Damage redirection (Warding Halo's goes into the halo, a pool of its own).
      for (const r of rows) {
        if (!/redirection/i.test(r.label || '') || /cap|per damage instance|chain/i.test(r.label)) continue;
        const halo = extra.find(x => /Halo health/i.test(x.label || ''));
        if (halo) { out.pools.push({ name, amount: halo.value, share: pct(top(r)) }); continue; }
        const cap = capOf(/redirection/i);
        out.redirection.push({ name, value: Math.min(pct(top(r)), cap == null ? 1 : cap), cap });
      }
      // Overguard: a rule's worked-out row first (Iron Skin from armour), else the gain row, held to its cap.
      const ogRule = extra.find(x => /^Overguard$/i.test(x.label || ''));
      const ogRow = rows.find(r => /^(base Overguard|Overguard gain)$/i.test(r.label || ''));
      const ogCap = rows.find(r => /^(Overguard cap|max Overguard)$/i.test(r.label || ''));
      if (ogRule || ogRow) {
        const amount = ogRule ? ogRule.value : top(ogRow), cap = ogCap ? top(ogCap) : null;
        out.overguard.push({ name, amount: cap != null ? Math.min(amount, cap) : amount, cap, perCast: true });
      }
      // Invulnerability seconds per cast.
      const inv = rows.filter(r => /invulnerab/i.test(r.label || '') && r.unit === 's' && !/cap|boost|bonus|passive|threshold|on break/i.test(r.label));
      if (inv.length) out.invulnerable.push({ name, seconds: Math.max(...inv.map(top).filter(v => v != null)) });
      // (s57 shakedown) Armour, shields and health the ability adds to the Warframe (Metamorphosis' Night Form, Scarab
      // Shell, Haven, Warcry, Renewal, Elemental Ward...): flat amounts and percentages, the first form's only where a page
      // lists several (Elemental Ward's elements, Metamorphosis' forms).
      const firstTab = (rows.find(r => r.tab) || {}).tab;
      const firstForm = rows.filter(r => !r.tab || r.tab === firstTab);
      const bonus = { name, armor: 0, armorPct: 0, shield: 0, shieldPct: 0, healthPct: 0 };
      for (const r of firstForm) {
        const l = r.label || '', v = top(r);
        if (v == null || !(v > 0) || /enemy|enemies|per |rate|duration|cost|drain|decay|multiplier to|threshold|Rubble|Rumbler|decoy|globe|bulwark|segment|sentry|drone|Venari|clone|twin|Scorn armor bonus per/i.test(l)) continue;
        if (/^(bonus )?armou?r (bonus|buff)$|^armou?r (bonus|buff)$|^min\.? armor bonus$/i.test(l) || /^(Scorn max armor bonus|armor bonus cap|bonus armor cap|armor cap)$/i.test(l)) { if (r.unit === '%') bonus.armorPct = Math.max(bonus.armorPct, v / 100); else bonus.armor = Math.max(bonus.armor, v); }
        else if (/shield (capacity )?bonus|ally shield capacity bonus/i.test(l)) { if (r.unit === '%') bonus.shieldPct = Math.max(bonus.shieldPct, v / 100); else bonus.shield = Math.max(bonus.shield, v); }
        else if (/^health bonus$/i.test(l)) bonus.healthPct = Math.max(bonus.healthPct, r.unit === 'x' ? v - 1 : v / 100);
      }
      // Gunfire dodged or redirected (Elude, Turbulence, Razorwing, The Vast Untime): a reduction against the share of
      // enemy damage that is projectiles. A decoy that draws fire (Decoy, Molt, Mallet...): the share it draws away.
      const H = global.PantheonAbilityMeasures, hand = H && H.HAND ? H.HAND[name] || {} : {}, B = H ? H.BASELINE : { gunfireShare: 0.6, drawFireShare: 0.5 };
      if (!hand.noBonus && (bonus.armor || bonus.armorPct || bonus.shield || bonus.shieldPct || bonus.healthPct)) (out.bonus = out.bonus || []).push(bonus);
      if (hand.evade) out.reduction.push({ name, value: hand.evade * B.gunfireShare, uncapped: hand.evade * B.gunfireShare, cap: null, note: 'against gunfire only: ' + Math.round(hand.evade * 100) + '% of projectiles, counted as ' + Math.round(B.gunfireShare * 100) + '% of enemy damage (a judgement)' });
      if (hand.drawFire) out.reduction.push({ name, value: B.drawFireShare, uncapped: B.drawFireShare, cap: null, note: 'draws enemy fire: counted as ' + Math.round(B.drawFireShare * 100) + '% of it (a judgement)' });
      // Hits stopped outright.
      if (name === 'Mesmer Skin') {
        const c = rows.find(r => r.label === 'number of charges');
        if (c && c.value != null) out.blocks.push({ name, hits: Math.ceil(c.value - 1e-9), invulnerable: RULES.mesmerInvulnerable, note: 'per cast' });
      }
      // (Wave E round 4 [17]) Omamori: each charm has a 50% chance to turn an enemy hit into a heal. Assumed: the number of
      // charms is three dice (3 to 18, 10.5 on average; the Helminth version 10 to 20, 15) and each charm is spent on the
      // hit it acts on, so half the charms turn a hit.
      if (name === 'Omamori') {
        const c = rows.find(r => /block chance/i.test(r.label || '')), charms = o.helminth && o.helminth.ability === 'Omamori' && A.Omamori && A.Omamori.frame !== frame ? RULES.omamoriCharms.helminth : RULES.omamoriCharms.own;
        if (c && c.value != null) out.blocks.push({ name, hits: charms * c.value / 100, invulnerable: 0, note: charms + ' charms on average, each ' + c.value + '% likely to turn a hit into a heal (assumed)' });
      }
    }
    if (/^Oberon( Prime)?$/.test(frame || '')) out.blocks.push({ name: 'Oberon passive', hits: RULES.oberonCharges, invulnerable: 0.25, note: 'per Health Orb picked up' });
    return out;
  }

  // ---- The survival numbers of a build ----
  // stats: { health, shield, armor } (PantheonFrameStats.build(...).stats). parts: kitParts() output plus any extra
  // reduction or redirection given by the caller (mods such as Adaptation, arcanes), all counted as up. opts: { frame,
  // overshields (now), catalyzing, grenadeFan, hildryn, rechargeBonus, delayReduction, shieldRefillsPerMinute (active
  // shield restores while under fire: Brief Respite, the Augur set, abilities), healPerSecond, hitsPerSecond }.
  function evaluate(stats, parts, opts) {
    const s = stats || {}, p = parts || {}, o = opts || {};
    const health = Math.max(0, Number(s.health) || 0), shield = Math.max(0, Number(s.shield) || 0), armor = Math.max(0, Number(s.armor) || 0);
    const harrow = /^Harrow( Prime)?$/.test(o.frame || '');
    const overshields = Math.min(Math.max(0, Number(o.overshields) || 0), harrow ? RULES.harrowOvershieldCap : RULES.overshieldCap);
    const armorDR = armorReduction(armor);
    const redirection = combine((p.redirection || []).map(x => x.value));
    const pure = combine((p.reduction || []).map(x => x.value));
    const net = combine([pure, redirection]);
    const effHealth = health * (armor + RULES.armorK) / RULES.armorK;
    const effShield = (shield + overshields) * RULES.shieldFactor;
    const overguard = (p.overguard || []).reduce((t, x) => t + (Number(x.amount) || 0), 0);
    const pools = (p.pools || []).reduce((t, x) => t + (x.share ? (Number(x.amount) || 0) / x.share : 0), 0);
    const guarded = net < 1 ? (effHealth + effShield) / (1 - net) : Infinity;
    const ogEff = redirection < 1 ? overguard / (1 - redirection) : Infinity;
    const ehp = guarded + ogEff + pools;
    // Damage taken on health, against what it would be with no armour or reduction.
    const healthTaken = (1 - armorDR) * (1 - net);
    // Shield gating.
    const hildryn = !!o.hildryn || /^Hildryn( Prime)?$/.test(o.frame || '');
    const gate = shieldGate(shield, { hildryn, catalyzing: o.catalyzing, grenadeFan: o.grenadeFan });
    const recharge = shieldRecharge(shield, o.rechargeBonus, o.delayReduction);
    const hits = Number(o.hitsPerSecond) > 0 ? Number(o.hitsPerSecond) : BASELINE.hitsPerSecond;
    const refills = Math.max(0, Number(o.shieldRefillsPerMinute) || 0);
    // Under steady fire shields only come back from active restores; each refill gives a gate, the refilled shields break
    // on the next hit, and no more than one gate fits in each (gate + one hit) window.
    const gatesPerMinute = gate ? Math.min(refills, 60 / (gate + 1 / hits)) : 0;
    const hitsShrugged = gatesPerMinute * (gate * hits + 1);
    const blocksPerCast = (p.blocks || []).reduce((t, x) => t + (Number(x.hits) || 0), 0);
    const invulnerable = (p.invulnerable || []).reduce((t, x) => t + (Number(x.seconds) || 0), 0);
    // The main way it survives: the biggest share of effective health, or shield gating when its hits a minute outweigh
    // what the shields themselves soak.
    const share = {
      health: health / (1 - net || 1),
      armour: (effHealth - health) / (1 - net || 1),
      shields: effShield / (1 - net || 1),
      reduction: guarded - (effHealth + effShield),
      overguard: ogEff + pools
    };
    let main = Object.entries(share).sort((a, b) => b[1] - a[1])[0][0];
    if (gate && hitsShrugged >= 10 && (shield < 300 || o.catalyzing)) main = 'gating';
    return {
      health, shield, armor, overshields, overguard, pools, effectiveHealth: ehp, effective: { health: effHealth, shields: effShield, guarded, overguard: ogEff + pools },
      armorReduction: armorDR, abilityReduction: pure, redirection, netReduction: net, healthTaken, lessDamage: 1 - healthTaken,
      gate: { seconds: gate, hildryn, catalyzing: !!o.catalyzing, perMinute: gatesPerMinute, hitsShrugged, hitsPerSecond: hits, refillsPerMinute: refills, overguardSeconds: overguard ? RULES.overguardGate : 0 },
      recharge, heal: Math.max(0, Number(o.healPerSecond) || 0), blocks: blocksPerCast, invulnerable, share, main, parts: p
    };
  }

  // ---- Words for players (docs/developer/writing-guide.md; plan 20b section 2) ----
  const n0 = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  const MAIN = { health: 'health', armour: 'armour', shields: 'shields', reduction: 'damage reduction', overguard: 'Overguard', gating: 'shield gating' };
  const WORD = { health: 'Health tank', armour: 'Takes less damage', shields: 'Shield gating', reduction: 'Takes less damage', overguard: 'Overguard', gating: 'Shield gating' };
  // { headline, lines: [card lines], how: [layer-3 lines] }.
  function card(r) {
    const lines = [], how = [];
    lines.push(n0(r.health) + ' health · ' + n0(r.shield) + ' shields · ' + n0(r.armor) + ' armour → Effective health ' + n0(r.effectiveHealth));
    lines.push('Mostly through ' + MAIN[r.main]);
    if (r.heal) lines.push('Heals ' + n0(r.heal) + ' a second');
    if (r.gate.seconds) lines.push('Safe for ' + (Math.round(r.gate.seconds * 10) / 10) + ' s each time shields break' + (r.gate.hitsShrugged >= 1 ? ' · shrugs off about ' + n0(r.gate.hitsShrugged) + ' hits a minute' : ''));
    if (r.lessDamage >= 0.005) lines.push('Takes ' + Math.round(r.lessDamage * 100) + '% less damage');
    if (r.overguard) lines.push(n0(r.overguard) + ' Overguard');
    if (r.blocks) lines.push('Blocks ' + r.blocks + ' hits');
    if (r.invulnerable) lines.push('Can\'t be hurt for ' + (Math.round(r.invulnerable * 10) / 10) + ' s each cast');
    how.push('Effective health = (health × (armour + 300) / 300 + shields × 2) ÷ (1 − other damage reduction), plus Overguard. Armour ' + n0(r.armor) + ' blocks ' + Math.round(r.armorReduction * 100) + '% of damage to health (WARFRAME Wiki: Armor, Health).');
    if (r.abilityReduction || r.redirection) how.push('Damage reduction from abilities and mods: ' + Math.round(r.abilityReduction * 100) + '%' + (r.redirection ? ', redirection ' + Math.round(r.redirection * 100) + '% (also covers Overguard)' : '') + '; several sources multiply, each held to its own cap; counted while the ability is up.');
    if (r.gate.seconds) how.push('Shield gate: ' + (r.gate.hildryn ? 'Hildryn\'s 3.5 s' : r.gate.catalyzing ? 'Catalyzing Shields\' 1.33 s' : 'from max shields, 0.33 s up to 2.5 s at 1,150') + '. Hits a minute assume ' + r.gate.hitsPerSecond + ' enemy hits a second and ' + n0(r.gate.refillsPerMinute) + ' shield refills a minute while under fire (natural recharge waits ' + (Math.round(r.recharge.delay * 10) / 10) + ' s without a hit).');
    how.push('Survival is compared between builds, not predicted. The game doesn\'t publish how often enemies hit you.');
    return { headline: WORD[r.main], lines, how };
  }

  const api = { RULES, BASELINE, armorReduction, combine, shieldGate, shieldRecharge, shieldMods, kitParts, evaluate, card };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSurvival = api;
})(typeof window !== 'undefined' ? window : globalThis);
