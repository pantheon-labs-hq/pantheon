// Pantheon engine: Omoikane, counsel (pure functions, no page and no helper).
// First version: counsel about the goals. For every goal it works out where it stands in the list's order and where
// it would stand if it were served first, and from that says what to do next and why, and whether another order of
// the goals would let more of them be built now. Plain rules over PantheonGoals; no AI (rule C7).
// Second part: the upgrade ladder for a weapon build (which mod to rank up next, by damage gained per Endo).
// Third part: synergies and conflicts in a weapon build (interplay).
// Not here: build suggestions, comparing whole plans (see the handoff).
'use strict';

(function (global) {
  const G = () => global.PantheonGoals;
  // Where a goal stands, nearest to done first.
  // ("Offer marked, fill later", 2026-12-18) 'unknown': no known recipe or shop (opts.noWay), so nothing to advise: last.
  const STAGES = ['have', 'coming', 'ready', 'order', 'credits', 'parts', 'gather', 'mastery', 'unknown'];
  const STAGE_TEXT = { have: 'You have it', coming: 'In the Foundry', ready: 'Ready to build', order: 'Ready if served first', credits: 'Only credits short',
    parts: 'Parts can be built now', gather: 'Things to get', mastery: 'Mastery rank too low', unknown: 'No known cost' };

  function names(list, name, max) {
    const shown = list.slice(0, max).map(name);
    return shown.join(', ') + (list.length > max ? ' and ' + (list.length - max) + ' more' : '');
  }

  // goals: the active goals in order [{ id, item, count }]; index: PantheonGoals.recipeIndex; account: buildAccount's
  // result or null. opts: { gathered(id), masteryOf(id) } as for PantheonGoals.plan, plus
  //   name(id): a thing's name; offers(id): where it is sold ([offer], as PantheonGoals.purchases takes);
  //   found: what in the world serves a goal right now ([{ text, to }], PantheonKairos.alerts' result);
  //   creditsPerDay: the measured pace (PantheonSeshat.flows), or null;
  //   bought(id): { each, text } for gear the Market sells built (PantheonGoals.plan's opts.bought): its goal is a purchase;
  //   comesWith(id): { ids } for gear that comes with other gear (PantheonGoals.plan's opts.comesWith): its path is that gear's.
  //   blueprintPrice(id): { each } for a blueprint that is only bought, for credits (PantheonGoals.plan's opts.blueprintPrice).
  //   noWay(id): true for a thing with no known recipe or shop (the page's Ganesha says): its goal is 'unknown', ranked
  //   last, with nothing missing or to buy, and one line of advice names such goals.
  // Returns { rows, advice, order }.
  //   rows: per goal, in the list's order: { goal, stage, stageText, missingKinds, missingUnits, credits, creditsShort,
  //         seconds, market (the Market sells it built: { each, credits, text }, or null), parts: [node] (parts that can be built now), buy: [{ id, count, offer, cost }] (missing things
  //         sold for something you can pay now), mastery: { needed, have }, rank (1 = chase first) }
  //   advice: [{ kind, goal (or null), title, why }] most useful first.
  //   order: { ids: [goal id] suggested, changed, readyNow, readyThen } (readyThen: goals that could be built at
  //          once in the suggested order; the order is only called `changed` when that is more than now).
  function counsel(goals, index, account, opts) {
    opts = opts || {};
    const name = opts.name || (id => String(id).split('/').pop());
    const planOpts = { gathered: opts.gathered, masteryOf: opts.masteryOf, bought: opts.bought, comesWith: opts.comesWith, blueprintPrice: opts.blueprintPrice };
    const active = (goals || []).filter(g => g && g.item && !g.done);
    const plan = G().plan(active, index, account, planOpts);
    const rows = active.map((goal, i) => {
      const g = plan.goals[i];
      const alone = G().plan([goal], index, account, planOpts).goals[0];
      const steps = g.tree ? G().nextSteps(g.tree) : { build: [], gather: [] };
      const parts = steps.build.filter(n => n !== g.tree);
      const buy = [];
      if (opts.offers) {
        for (const m of g.missing) {
          const p = G().purchases({ missing: [m] }, opts.offers, account);
          const t = p.totals[0];
          if (p.lines.length && t && t.held != null && t.short === 0 && (!t.rank || t.rank.have >= t.rank.needed)) buy.push(p.lines[0]);
        }
      }
      let stage;
      if (g.done) stage = 'have';
      else if (g.coming) stage = 'coming';
      else if (opts.noWay && g.tree && !g.tree.recipe && opts.noWay(goal.item)) stage = 'unknown';
      else if (g.mastery && g.mastery.short) stage = 'mastery';
      else if (g.ready) stage = 'ready';
      else if (alone.ready) stage = 'order';
      else if (!g.missing.length && g.creditsShort > 0) stage = 'credits';
      else if (parts.length) stage = 'parts';
      else stage = 'gather';
      // (A goal with no known way lists nothing as missing or to buy: Pantheon cannot say what it takes.)
      const miss = stage === 'unknown' ? [] : g.missing;
      return { goal, stage, stageText: stage === 'ready' && g.tree && g.tree.market ? 'Ready to buy' : STAGE_TEXT[stage], missingKinds: miss.length, missingUnits: miss.reduce((s, m) => s + m.count, 0), missing: miss,
        credits: g.credits, creditsShort: g.creditsShort, seconds: g.seconds, market: (g.tree && g.tree.market) || null, parts: stage === 'unknown' ? [] : parts, buy: stage === 'unknown' ? [] : buy, mastery: g.mastery, rank: 0 };
    });

    // Which to chase first: nearest to done, then fewest kinds missing, then the shortest build.
    const score = r => STAGES.indexOf(r.stage) * 1e9 + r.missingKinds * 1e6 + Math.min(999999, r.seconds / 60);
    const ranked = rows.map((r, i) => ({ r, i })).sort((a, b) => score(a.r) - score(b.r) || a.i - b.i);
    ranked.forEach((x, k) => { x.r.rank = k + 1; });
    const ids = ranked.map(x => x.r.goal.id);
    const readyNow = rows.filter(r => r.stage === 'ready').length;
    const then = G().plan(ranked.map(x => x.r.goal), index, account, planOpts);
    const readyThen = then.goals.filter(g => g.ready).length;
    const order = { ids, changed: readyThen > readyNow && ids.some((id, i) => id !== active[i].id), readyNow, readyThen };

    const advice = [];
    const say = (kind, goal, title, why) => advice.push({ kind, goal, title, why });
    const label = goal => name(goal.item) + (goal.count > 1 ? ' ×' + goal.count : '');
    for (const r of rows) if (r.stage === 'have') say('have', r.goal, 'Mark ' + label(r.goal) + ' finished', 'You already have it, so it only takes up a place in the list.');
    // ("Read the wiki lines too") Gear the Market sells built is bought, not built.
    const market = r => !!r.market;
    for (const r of rows) if (r.stage === 'ready') say('ready', r.goal, market(r) ? 'Buy ' + label(r.goal) + ' built from the Market now' : 'Build ' + label(r.goal) + ' now',
      market(r) ? 'It costs ' + Math.round(r.credits).toLocaleString(PantheonFormat.locale()) + ' credits, which you hold; there is nothing to build.' : 'Every part and the credits are in hand' + (r.seconds ? '; the build takes ' + G().duration(r.seconds) + '.' : '.'));
    // (BH3-056) A goal the Market sells built is bought, not built.
    for (const r of rows) if (r.stage === 'order') say('order', r.goal, label(r.goal) + (market(r) ? ' could be bought now if it came first' : ' could be built now if it came first'),
      'Goals above it in the list hold what it needs. Moving it up lets you ' + (market(r) ? 'buy' : 'build') + ' it today; those goals then wait for what it took.');
    for (const r of rows) if (r.parts.length && r.stage !== 'ready' && r.stage !== 'have' && r.stage !== 'coming') {
      say('parts', r.goal, 'Start ' + (r.parts.length === 1 ? 'a part' : r.parts.length + ' parts') + ' of ' + label(r.goal) + ': ' + names(r.parts.map(n => n.id), name, 4),
        'Everything ' + PantheonFormat.word(r.parts.length, 'it needs', 'they need') + ' is in hand, and the Foundry works while you play.' + (r.missingKinds ? ' The goal still needs ' + r.missingKinds + PantheonFormat.word(r.missingKinds, ' other thing.', ' other things.') : ''));
    }
    // Credits the goals have not claimed: a purchase in credits beyond that eats into them. (A blueprint's price that the
    // goals' sum already holds is not taken from them twice.)
    const freeCredits = plan.credits.held - plan.credits.needed;
    for (const r of rows) for (const b of r.buy) {
      const counted = (r.missing.find(m => m.id === b.id) || {}).credits || 0;
      say('buy', r.goal, 'Buy ' + name(b.id) + (b.count > 1 ? ' ×' + b.count : '') + ' for ' + label(r.goal),
        'It is always sold' + (b.offer.shop ? ' (' + b.offer.shop + ')' : '') + ' for ' + Math.round(b.cost).toLocaleString(PantheonFormat.locale()) + ' ' + b.offer.currency + ', which you hold.' + (b.offer.currency === 'credits' && b.cost > Math.max(0, freeCredits + counted) ? ' The builds of your goals want those credits too, so it puts them further short.' : '') + ' It may also drop.');
    }
    for (const f of opts.found || []) if (f && f.text) say('world', null, f.text, 'It is in the world right now and serves a goal' + (f.to ? '; it ends, so it comes before things that can wait.' : '.'));
    for (const r of rows) if (r.stage === 'credits') {
      const days = opts.creditsPerDay > 0 ? Math.ceil((r.creditsShort / opts.creditsPerDay) * 10) / 10 : null;
      say('credits', r.goal, label(r.goal) + ' needs ' + Math.round(r.creditsShort).toLocaleString(PantheonFormat.locale()) + ' more credits', (market(r) ? 'The Market sells it built; only the credits are missing' : 'Every part is in hand; only the credits are missing')
        + (days != null ? ', about ' + (days < 1.5 ? 'a day' : days + ' days') + ' at your pace of the last 7 days.' : '.'));
    }
    const gather = rows.filter(r => r.stage === 'gather').sort((a, b) => a.missingKinds - b.missingKinds || a.seconds - b.seconds);
    if (gather.length) {
      const r = gather[0];
      const things = r.missingKinds + PantheonFormat.word(r.missingKinds, ' thing', ' things') + ' to get';
      say('closest', r.goal, (gather.length > 1 ? 'Closest of the rest: ' + label(r.goal) + ', ' : label(r.goal) + ': ') + things,
        'Still to get: ' + names(r.missing.map(m => m.id), name, 5) + '. Where each comes from is in Ganesha.');
    }
    for (const r of rows) if (r.stage === 'mastery') say('mastery', r.goal, label(r.goal) + ' needs mastery rank ' + r.mastery.needed, 'You are rank ' + r.mastery.have + ', so it cannot be built or used yet whatever you gather. Lugh shows what raises your rank.');
    for (const r of rows) if (r.stage === 'coming') say('coming', r.goal, label(r.goal) + ' is in the Foundry', 'Nothing to do but claim it when it is done.');
    const unknown = rows.filter(r => r.stage === 'unknown');
    if (unknown.length) say('unknown', unknown.length === 1 ? unknown[0].goal : null, (unknown.length === 1 ? '1 goal' : unknown.length + ' goals') + ' with no known cost: ' + names(unknown.map(r => r.goal), label, 4),
      'Pantheon has no cost for ' + PantheonFormat.word(unknown.length, 'it', 'them') + ' (Ganesha shows what the wiki says), so ' + PantheonFormat.word(unknown.length, 'it is', 'they are') + ' left out of this advice. Owning ' + PantheonFormat.word(unknown.length, 'it finishes the goal.', 'one finishes its goal.'));
    return { rows, advice, order };
  }

  // ---------- The upgrade ladder (plan D2, "Kaizen") ----------
  // What ranking a mod up costs: 10 Endo times the rarity's weight, doubling with every rank already on it, and 48.3
  // credits for each Endo (the wiki's fusion table: a Rare mod to rank 10 is 30,690 Endo, a Primed one 40,920 Endo
  // and 1,976,436 credits).
  // (normalise, 2026-12-19) The weight is the rarity's place in the shared vocabulary's order (rarity.order).
  const RARITY_WEIGHT = PantheonVocab.map('rarity', 'order');
  const CREDITS_PER_ENDO = 48.3;
  function rankCost(rarity, from, to) {
    const w = RARITY_WEIGHT[String(rarity || '').toUpperCase()];
    if (!w || !(to > from) || from < 0) return null;
    const endo = 10 * w * (Math.pow(2, to) - Math.pow(2, from));
    return { endo, credits: Math.round(endo * CREDITS_PER_ENDO) };
  }
  function topRank(mod) {
    return mod && Array.isArray(mod.levelStats) && mod.levelStats.length ? mod.levelStats.length - 1 : (Number(mod && mod.fusionLimit) || 0);
  }

  // The cheapest rank-ups of a build's mods, in order of damage gained per Endo.
  //   build: the weapon engine's build ({ mods: [{ mod, rank } | null], exilus: { mod, rank } | null, ... }).
  //   evaluate(build) -> { dps } (the page chooses what is measured: burst damage, or against a benchmark enemy).
  //   opts: { maxSteps (default 80), endoHeld (to mark what you can pay for now),
  //           room(build) -> the mod capacity left over (negative = does not fit); without it capacity is not checked }.
  // One rank at a time: every mod that can still go up is tried one rank higher, the one that gains most per Endo is
  // taken, and so on until nothing gains. Steps on the same mod in a row are joined into one line.
  // Returns { base (dps now), lines: [{ slot ('mods' | 'exilus'), index, mod, from, to, endo, credits, gain (share
  //   of the damage before this line), dpsAfter, totalEndo, totalCredits, totalGain (against base), affordable }],
  //   flat: [{ slot, index, mod, from, top, endo, credits }] (rank-ups that change nothing Pantheon counts),
  //   skipped: [{ slot, index, mod, why }], final (dps with every line taken),
  //   blocked: [{ slot, index, mod, from, gain (of one more rank), short (capacity it lacks) }] (the next rank would
  //   gain but does not fit, best gain first), capacity: { start, end } (left over before and after; null unchecked) }.
  // A rank that does not fit is never taken. Capacity only shrinks as ranks go on, so what is blocked stays blocked.
  function ladder(build, evaluate, opts) {
    opts = opts || {};
    const maxSteps = opts.maxSteps > 0 ? opts.maxSteps : 80;
    const clone = b => Object.assign({}, b, { mods: (b.mods || []).map(s => (s ? Object.assign({}, s) : null)), exilus: b.exilus ? Object.assign({}, b.exilus) : null });
    let cur = clone(build);
    const dpsOf = b => { const r = evaluate(b); return r && isFinite(r.dps) ? Number(r.dps) || 0 : 0; };
    const base = dpsOf(cur);
    const room = typeof opts.room === 'function' ? b => Number(opts.room(b)) : null;
    const startRoom = room ? room(cur) : null;
    const slots = b => (b.mods || []).map((s, i) => ({ slot: 'mods', index: i, s })).concat(b.exilus ? [{ slot: 'exilus', index: 0, s: b.exilus }] : []).filter(x => x.s && x.s.mod);
    const pick = (b, x) => (x.slot === 'exilus' ? b.exilus : b.mods[x.index]);
    const skipped = [];
    const open = new Set();
    for (const x of slots(cur)) {
      const top = topRank(x.s.mod), key = x.slot + x.index;
      if (/\/Randomized\//.test(x.s.mod.uniqueName || '') || x.s.mod.riven) { skipped.push({ slot: x.slot, index: x.index, mod: x.s.mod, why: 'a riven is not ranked with Endo the same way' }); continue; }
      if (!(x.s.rank < top)) continue;
      if (!rankCost(x.s.mod.rarity, x.s.rank, x.s.rank + 1)) { skipped.push({ slot: x.slot, index: x.index, mod: x.s.mod, why: 'its rarity is not known, so its cost is not' }); continue; }
      open.add(key);
    }
    const steps = [];
    let dps = base;
    while (steps.length < maxSteps && open.size) {
      let best = null;
      for (const x of slots(cur)) {
        const key = x.slot + x.index;
        if (!open.has(key)) continue;
        const trial = clone(cur);
        pick(trial, x).rank = x.s.rank + 1;
        if (room && room(trial) < 0) continue;
        const after = dpsOf(trial), cost = rankCost(x.s.mod.rarity, x.s.rank, x.s.rank + 1);
        const per = (after - dps) / cost.endo;
        if (after > dps * (1 + 1e-9) && (!best || per > best.per)) best = { x, key, trial, after, cost, per };
      }
      if (!best) break;
      steps.push({ slot: best.x.slot, index: best.x.index, mod: best.x.s.mod, from: best.x.s.rank, to: best.x.s.rank + 1, endo: best.cost.endo, credits: best.cost.credits, before: dps, dpsAfter: best.after });
      cur = best.trial; dps = best.after;
      if (!(pick(cur, best.x).rank < topRank(best.x.s.mod))) open.delete(best.key);
    }
    // Join steps on the same mod that follow each other.
    const lines = [];
    for (const s of steps) {
      const last = lines[lines.length - 1];
      if (last && last.slot === s.slot && last.index === s.index) { last.to = s.to; last.endo += s.endo; last.credits += s.credits; last.dpsAfter = s.dpsAfter; }
      else lines.push(Object.assign({}, s));
    }
    let totalEndo = 0, totalCredits = 0;
    for (const l of lines) {
      totalEndo += l.endo; totalCredits += l.credits;
      l.gain = l.before > 0 ? l.dpsAfter / l.before - 1 : 0;
      l.totalEndo = totalEndo; l.totalCredits = totalCredits; l.totalGain = base > 0 ? l.dpsAfter / base - 1 : 0;
      l.affordable = opts.endoHeld == null ? null : totalEndo <= opts.endoHeld;
      delete l.before;
    }
    // What is left: the next rank would gain but does not fit (blocked), or it can go up and gains nothing counted.
    const flat = [], blocked = [];
    for (const x of slots(cur)) {
      if (!open.has(x.slot + x.index)) continue;
      if (room) {
        const trial = clone(cur);
        pick(trial, x).rank = x.s.rank + 1;
        const left = room(trial);
        if (left < 0) {
          const after = dpsOf(trial);
          if (after > dps * (1 + 1e-9)) { blocked.push({ slot: x.slot, index: x.index, mod: x.s.mod, from: x.s.rank, gain: dps > 0 ? after / dps - 1 : 0, short: -left }); continue; }
        }
      }
      const top = topRank(x.s.mod), cost = rankCost(x.s.mod.rarity, x.s.rank, top);
      flat.push({ slot: x.slot, index: x.index, mod: x.s.mod, from: x.s.rank, top, endo: cost.endo, credits: cost.credits });
    }
    blocked.sort((a, b) => b.gain - a.gain);
    return { base, lines, flat, skipped, blocked, capacity: { start: startRoom, end: room ? room(cur) : null }, final: dps };
  }

  // ---------- Synergies and conflicts (plan C4, "Metis") ----------
  // Two parts. Measured: for every pair of fitted things (mods, Exilus, arcane, Warframe arcanes) the build is worked
  // out with both, with either and with neither, which says how much each is worth with the other fitted and
  // without it. Rules: what the game forbids or wastes, and pairings the codex names (§3, §16), each checked against
  // the build's own numbers. Thoth's audit (each slot alone, damage types against the target, duplicates) is not
  // repeated here.
  // (normalise, 2026-12-19) From engine/damage.js, the one list.
  const MERGED_FROM = PantheonDamage.COMBINED_FROM;
  const PRIMARIES = PantheonDamage.PRIMARY;
  // build: the weapon engine's build. evaluate(build) -> { dps, result } (result: computeWeapon's, for the rules).
  // info: { effectsOf(slot) -> { always, conditional } (PantheonWeapon.modEffects), target: { name, faction } | null,
  //   damageTypes, typeMultiplier(damageTypes, type, faction), baneFor(factions, faction), lift (default 1.1: a
  //   pair is shown when one is worth that many times more, or less, with the other fitted) }.
  // Returns { dps, pairs: [{ kind ('lift' | 'overlap'), a, b (labels), factor, withOther, withoutOther, shared, why }],
  //   findings: [{ level ('good' | 'bad' | 'warn' | 'info'), kind ('synergy' | 'conflict' | 'note'), title, why }] }.
  //   withOther / withoutOther: what a is worth (share of damage added) with b fitted and without it.
  function interplay(build, evaluate, info) {
    info = info || {};
    const lift = info.lift > 1 ? info.lift : 1.1;
    const dpsOf = b => { const r = evaluate(b); return r && isFinite(r.dps) ? Number(r.dps) || 0 : 0; };
    const full = evaluate(build) || {};
    const base = full && isFinite(full.dps) ? Number(full.dps) || 0 : 0;
    const res = full.result || {};
    const pct = x => (Math.round(x * 1000) / 10).toLocaleString(PantheonFormat.locale()) + '%';
    const effectsOf = typeof info.effectsOf === 'function' ? info.effectsOf : () => ({ always: [], conditional: [] });

    // Everything fitted, each with a way to take it out.
    const entries = [];
    const drop = (key, i) => b => Object.assign({}, b, key === 'mods' || key === 'frameArcanes' ? { [key]: (b[key] || []).map((x, j) => (j === i ? null : x)) } : { [key]: null });
    (build.mods || []).forEach((s, i) => { if (s && s.mod) entries.push({ label: s.mod.name + ' (slot ' + (i + 1) + ')', s, take: drop('mods', i) }); });
    if (build.exilus && build.exilus.mod) entries.push({ label: build.exilus.mod.name + ' (Exilus)', s: build.exilus, take: drop('exilus') });
    if (build.arcane && build.arcane.mod) entries.push({ label: build.arcane.mod.name + ' (arcane)', s: build.arcane, take: drop('arcane') });
    (build.frameArcanes || []).forEach((a, i) => { if (a && a.mod) entries.push({ label: a.mod.name + ' (Warframe arcane)', s: a, take: drop('frameArcanes', i) }); });
    for (const e of entries) {
      const fx = effectsOf(e.s) || { always: [], conditional: [] };
      e.effects = (fx.always || []).concat(...(fx.conditional || []).map(c => c.effects || []));
      e.stats = new Set(e.effects.map(x => x.stat));
      e.elements = new Set(e.effects.filter(x => x.stat === 'element' || x.stat === 'physical').map(x => x.type));
      e.without = dpsOf(e.take(build));
    }
    const has = stat => entries.filter(e => e.stats.has(stat));

    // ---- Measured pairs ----
    const pairs = [];
    if (base > 0) {
      for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i], b = entries[j];
        if (!(a.without > 0 && b.without > 0)) continue;
        const none = dpsOf(a.take(b.take(build)));
        if (!(none > 0)) continue;
        const withOther = base / a.without - 1, withoutOther = b.without / none - 1;
        const factor = (base * none) / (a.without * b.without);
        // Mods that raise the same stat add together, so each is worth less beside the other; that is how the game
        // stacks them, not a conflict, so such pairs are only shown when they lift. Elemental and physical mods all
        // add to one pool (a share of the base damage), whichever their types: one bucket. Whether their merged
        // element suits the target is rule 6 below.
        const bucket = s => (s === 'physical' ? 'element' : s);
        const bBuckets = new Set([...b.stats].map(bucket));
        const shared = [...new Set([...a.stats].map(bucket))].filter(s => bBuckets.has(s));
        let why = '';
        const both = (x, y) => (a.stats.has(x) && b.stats.has(y)) || (a.stats.has(y) && b.stats.has(x));
        if (both('critChance', 'critDamage')) why = 'Critical damage counts only on critical hits, so it is worth as much as the critical chance beside it.';
        else if (both('critChance', 'procOnCrit')) why = 'A status on critical hits lands as often as hits crit.';
        else if (both('damagePerStatusType', 'element') || both('damagePerStatusType', 'statusChance')) why = 'A bonus per status type grows with the statuses the build applies.';
        else if (a.elements.size && b.elements.size && [...a.elements].some(t => PRIMARIES.includes(t)) && [...b.elements].some(t => PRIMARIES.includes(t))) {
          why = factor >= 1 ? 'Their elements merge into one that this target takes more damage from.' : 'Their elements merge into one that does less against this target than each would alone.';
        }
        if (factor >= lift) pairs.push({ kind: 'lift', a: a.label, b: b.label, factor, withOther, withoutOther, shared, why });
        // Working against each other only when each adds less damage beside the other, not just a smaller share:
        // two mods feeding separate damage (direct hits and bleeds, say) add together, which lowers the factor while
        // each still adds as much or more beside the other (owner, 2026-11-24: Hunter Munitions with Infected Clip).
        else if (factor <= 1 / lift && !shared.length && base + none < a.without + b.without) pairs.push({ kind: 'overlap', a: a.label, b: b.label, factor, withOther, withoutOther, shared, why });
      }
      pairs.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'lift' ? -1 : 1) || (x.kind === 'lift' ? y.factor - x.factor : x.factor - y.factor));
    }

    // ---- Rules ----
    const findings = [];
    const say = (level, kind, title, why) => findings.push({ level, kind, title, why });
    const names = list => list.map(e => e.s.mod.name).join(', ');
    // 1. Mods the game does not let you fit together (more than one of a family, upgraded and plain versions).
    for (const c of res.conflicts || []) if (!/ is fitted twice$/.test(c)) say('bad', 'conflict', c.charAt(0).toUpperCase() + c.slice(1), 'The game refuses the second one, so this build cannot be made as it stands.');
    // 2. An Acuity mod locks multishot, so multishot mods do nothing.
    const locks = has('multishotLocked'), multi = has('multishot').filter(e => !e.stats.has('multishotLocked'));
    if (locks.length && multi.length) say('bad', 'conflict', names(locks) + ' locks multishot, so ' + names(multi) + ' does nothing', 'An Acuity mod fixes multishot where it is; the slot is better used for something else.');
    // 3. Faction mods against the target.
    const bane = entries.filter(e => e.stats.has('faction'));
    if (bane.length && info.target && info.target.faction && typeof info.baneFor === 'function') {
      if (info.baneFor(res.factions || {}, info.target.faction) > 1) say('good', 'synergy', names(bane) + ' fits ' + info.target.name, 'Its bonus counts against ' + info.target.faction + '.');
      else say('bad', 'conflict', names(bane) + ' does nothing against ' + info.target.name, 'Its bonus is for another faction than ' + info.target.faction + '. Change the mod, or the target if this build is for another faction.');
    }
    // 4. A bonus per status type: how many types this build applies by itself, and how often statuses land.
    const perStatus = has('damagePerStatusType');
    if (perStatus.length) {
      const total = Object.values(res.perType || {}).reduce((s, v) => s + (v || 0), 0);
      const types = new Set(Object.entries(res.perType || {}).filter(([, v]) => total > 0 && v / total >= 0.02).map(([t]) => t));
      for (const p of res.ruleProcs || []) if (p.type) types.add(p.type);
      for (const t of Object.keys(res.forcedProcs || {})) types.add(t);
      const list = [...types].sort();
      const sc = Number(res.statusChance) || 0;
      if (list.length < 3) say('warn', 'conflict', names(perStatus) + ' with only ' + list.length + ' status type' + PantheonFormat.s(list.length), 'It adds damage for each status type on the target, and this build applies ' + (list.length ? list.join(', ') : 'none') + ' by itself. More elements, or statuses from your Warframe or squad, raise it.');
      else if (sc < 0.15) say('warn', 'conflict', names(perStatus) + ' with ' + pct(sc) + ' status chance', 'It needs statuses on the target, and at this chance they land slowly. Status chance mods feed it.');
      else say('good', 'synergy', names(perStatus) + ' with ' + list.length + ' status types', 'This build applies ' + list.join(', ') + ' at ' + pct(sc) + ' status chance, and each type on the target adds its bonus. Under Conditions in Hephaestus, the number of types counted is yours to set.');
    }
    // 5. Critical damage and statuses on critical hits against the critical chance.
    const cc = Number(res.critChance) || 0;
    const critDamage = has('critDamage').filter(e => !e.stats.has('critChance'));
    if (critDamage.length && cc < 0.2) say('warn', 'conflict', names(critDamage) + ' at ' + pct(cc) + ' critical chance', 'Critical damage counts only on critical hits, and only ' + pct(cc) + ' of hits crit. Critical chance first makes it worth more.');
    const onCrit = has('procOnCrit');
    if (onCrit.length) {
      if (cc >= 1) say('good', 'synergy', names(onCrit) + ' with ' + pct(cc) + ' critical chance', 'Every hit crits, so its status lands on every hit it can.');
      else if (cc < 0.25) say('warn', 'conflict', names(onCrit) + ' at ' + pct(cc) + ' critical chance', 'It applies its status only on critical hits, and only ' + pct(cc) + ' of hits crit.');
    }
    // 6. Elements from mods that merge (slot order decides the pairs): against the target's weaknesses.
    const modElements = new Set();
    for (const e of entries) for (const t of e.elements) if (PRIMARIES.includes(t)) modElements.add(t);
    if (info.target && info.target.faction && info.damageTypes && typeof info.typeMultiplier === 'function') {
      const total = Object.values(res.perType || {}).reduce((s, v) => s + (v || 0), 0);
      for (const [t, parts] of Object.entries(MERGED_FROM)) {
        const v = (res.perType || {})[t] || 0;
        if (!(total > 0 && v / total >= 0.05) || !parts.some(p => modElements.has(p))) continue;
        const m = info.typeMultiplier(info.damageTypes, t, info.target.faction);
        if (m < 1) say('warn', 'conflict', parts.join(' and ') + ' merge into ' + t + ', which ' + info.target.faction + ' resists', t + ' is ' + pct(v / total) + ' of the damage. The order of the element mods decides which pair merges: moved or swapped, the same mods can make another element.');
        else if (m > 1) say('good', 'synergy', parts.join(' and ') + ' merge into ' + t + ', which ' + info.target.faction + ' is weak to', t + ' is ' + pct(v / total) + ' of the damage.');
      }
    }
    // 7. Viral with Slash: Viral statuses raise damage to health, bleeding included (codex §16).
    {
      const total = Object.values(res.perType || {}).reduce((s, v) => s + (v || 0), 0);
      const share = t => (total > 0 ? ((res.perType || {})[t] || 0) / total : 0);
      const slashRule = (res.ruleProcs || []).some(p => p.type === 'Slash');
      if (share('Viral') >= 0.05 && (share('Slash') >= 0.15 || slashRule)) say('good', 'synergy', 'Viral with Slash', 'Viral statuses raise damage to health, and bleeding from Slash is damage to health. ' + (info.statusCounted ? 'The fight with status effects is in the numbers here.' : 'Status damage over time is not in the numbers here, so this pairing is worth more than they show.'));
    }
    // 8. Combo mods with the combo multiplier left at 1.
    const comboMods = entries.filter(e => e.stats.has('critChancePerCombo') || e.stats.has('statusChancePerCombo'));
    const combo = Number((build.conditions || {}).comboMultiplier) || 1;
    if (comboMods.length && combo <= 1) say('info', 'note', names(comboMods) + ' grows with the combo multiplier', 'The combo multiplier is set to 1 under Conditions, so its bonus shows as nothing here. In a fight it grows with every hit.');
    // 9. Mod sets that are not complete.
    for (const s of res.sets || []) {
      if (!s.of || s.total >= s.of) continue;
      const setName = String(s.id).split('/').slice(-2)[0].replace(/^Sacrifice$/, 'Sacrificial');
      if (/Sacrifice/.test(s.id)) say('warn', 'conflict', setName + ' set: ' + s.total + ' of ' + s.of + ' pieces', 'Its bonus, both mods 25% stronger, needs every piece fitted.');
      else say('info', 'note', setName + ' set: ' + s.total + ' of ' + s.of + ' pieces', 'The set bonus grows with each piece' + (s.elsewhere ? ' (' + s.elsewhere + ' on your other gear, as set under Conditions)' : '; pieces on your other gear count too, set under Conditions') + '.');
    }
    const order = { bad: 0, warn: 1, good: 2, info: 3 };
    findings.sort((x, y) => order[x.level] - order[y.level]);
    return { dps: base, pairs, findings };
  }

  // Builds side by side (plan 27 item 2, s50). columns: [{ label, values: { key: number | null } }]; metrics:
  // [{ key, label, better: 'high' | 'low' }]. One row a metric: the columns' values in order and which columns hold
  // the best one (several when they tie; none when fewer than two columns have a value, or all are equal).
  function compare(columns, metrics) {
    return (metrics || []).map(m => {
      const values = (columns || []).map(c => { const v = c && c.values ? c.values[m.key] : null; return v == null || !isFinite(v) ? null : Number(v); });
      const have = values.filter(v => v != null);
      let best = [];
      if (have.length >= 2) {
        const top = m.better === 'low' ? Math.min.apply(null, have) : Math.max.apply(null, have);
        if (have.some(v => v !== top)) best = values.map((v, i) => (v === top ? i : -1)).filter(i => i >= 0);
      }
      return { key: m.key, label: m.label, better: m.better === 'low' ? 'low' : 'high', values, best };
    });
  }

  const api = { counsel, ladder, interplay, compare, rankCost, topRank, STAGES, STAGE_TEXT, RARITY_WEIGHT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonOmoikane = api;
})(typeof window !== 'undefined' ? window : globalThis);
