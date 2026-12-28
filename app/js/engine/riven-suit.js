// Pantheon engine: how well a Riven's stats suit its weapon (2026-12-27; the owner, on the Riven check: "Yes. How are you
// going to calculate 'suits this weapon'?"). Beside the roll (how strong each value is), which says nothing about whether
// the stats are any use. Pure functions: the damage calculation is passed in; nothing is fetched, kept or sent.
//
// How: a build of the weapon without a Riven is the start (your own, or plain ones made here: several, each round other
// elements, because the best mods beside a Riven with Toxin are not the best beside one with Heat, the leading ones made
// better mod by mod; the best of them counts). The Riven's stats, every one at its middle roll and rank 8, are put in, and the damage a second is worked out with and without them. The same is done for the best stats this weapon's
// Rivens can have. The mark is the Riven's gain against that best gain, 0 to 100, in factors (doubling the damage is halfway
// to making it four times as much), because the stats multiply each other. So a strong or weak roll does not change the
// mark, and the two marks never say the same thing twice.
//   - The best: the two or three buffs with the largest gain together, with a curse that costs no damage. A Riven that
//     holds a stat only a Riven Splicer gives is set against the best with one such stat, any other against the best that
//     can be rolled. Searched among the buffs that gain most alone ("best found").
//   - What each stat adds: the damage with the whole Riven against the damage without that one stat.
//   - A stat that adds no damage (Zoom, Range, Punch Through ...) counts nothing in the mark, and is named, because it can
//     be wanted for other reasons. So are damage against one faction and weak point stats: they depend on what you shoot.
// Compared on 2026-12-27 with a list of good rolls that players keep (28 weapons; only read, nothing of it is here): the rolls
// it recommends beat 93 of 100 random ones on average. A melee weapon has more than one use, so the page judges it three ways
// (riven-suit-page.js); before, its rolls for heavy attacks and its Range counted for nothing. Where the two still differ: a
// Puncture curse, which players call harmless and which costs real damage here on weapons that proc it often (each stack on
// the enemy adds 5% critical chance, up to 25%: WARFRAME Wiki, Puncture Damage, read 2026-12-27).
'use strict';

(function (global) {
  const RANK = 8, MIDDLE = 0.5, AMONG = 9;   // AMONG: how many buffs, by what they gain alone, the best is searched in
  // Stats whose worth depends on the enemy or on where you hit: left out of the damage, for this Riven and for the best.
  const APART = { faction: /^Weapon(Melee)?FactionDamage/, weak: /^WeaponWeakpoint/ };
  function apart(tag) { return APART.faction.test(tag) ? 'faction' : APART.weak.test(tag) ? 'weak' : ''; }

  // The Riven's stats at the middle roll: [{ tag, curse, value }].
  function middle(stats, entries) {
    const R = global.PantheonRiven, curses = stats.filter(s => s.curse).length, buffs = stats.length - curses;
    return stats.map(s => {
      const e = entries.find(x => x.tag === s.tag), v = e && R.statValue(e.upgradeValues[0].value, RANK, buffs, curses, !!s.curse, MIDDLE);
      return v == null ? null : { tag: s.tag, curse: !!s.curse, value: v };
    });
  }
  function spliced(tag) { return global.PantheonRiven.SPLICED_TAGS.indexOf(tag) >= 0; }
  function counted(list) { return list.filter(s => !apart(s.tag)); }

  // The best buffs, as a generator that gives way after each damage calculation (the page works a few milliseconds at a
  // time). o: { entries, score([{ tag, curse, value }]) -> damage a second, spliced: one stat from a Riven Splicer may be
  // among them }. Returns { gain, tags }.
  function* best(o) {
    const R = global.PantheonRiven, bare = o.score([]);
    const usable = o.entries.filter(e => e.upgradeValues && e.upgradeValues[0] && !apart(e.tag) && (o.spliced || !spliced(e.tag)));
    // (two or three buffs, both with a curse, whose own effect is left out: one that costs no damage)
    const put = (tags, n) => tags.map(t => ({ tag: t, curse: false, value: R.statValue(usable.find(e => e.tag === t).upgradeValues[0].value, RANK, n, 1, false, MIDDLE) }));
    const alone = [];
    for (const e of usable) { alone.push({ tag: e.tag, gain: o.score(put([e.tag], 3)) / bare - 1 }); yield; }
    const top = alone.filter(x => x.gain > 1e-4).sort((a, b) => b.gain - a.gain).slice(0, AMONG).map(x => x.tag);
    let out = { gain: 0, tags: [] };
    const consider = tags => {
      if (tags.filter(spliced).length > 1) return;
      const gain = o.score(put(tags, tags.length)) / bare - 1;
      if (gain > out.gain) out = { gain, tags };
    };
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
      consider([top[i], top[j]]); yield;
      for (let k = j + 1; k < top.length; k++) { consider([top[i], top[j], top[k]]); yield; }
    }
    return out;
  }

  // One Riven against that best. o: { stats: [{ tag, label, curse }], entries, score, best }. Returns { mark (0-100, or null
  // when nothing raises this weapon's damage), gain, bestGain, stats: [{ tag, label, curse, adds (a share of the damage, or
  // null), apart }] }, or null when a stat is not one this weapon's Rivens have.
  function judge(o) {
    const all = middle(o.stats, o.entries);
    if (!all.length || all.some(x => !x)) return null;
    const on = counted(all), bare = o.score([]), full = o.score(on), gain = full / bare - 1;
    if (!(bare > 0) || !isFinite(gain)) return null;
    const bestGain = Math.max(o.best.gain, gain);
    return { mark: bestGain > 1e-4 ? Math.round(100 * Math.log(1 + Math.max(0, gain)) / Math.log(1 + bestGain)) : null, gain, bestGain,
      stats: o.stats.map((s, i) => {
        const why = apart(s.tag);
        return { tag: s.tag, label: s.label, curse: !!s.curse, apart: why, adds: why ? null : full / o.score(on.filter(x => x !== all[i])) - 1 };
      }) };
  }

  // The elements the plain builds are made round. Two that combine stand first (Cold and Toxin make Viral), what is to stay
  // itself after them. With one of a pair only, the Riven can bring the other.
  // PLAIN: no elements but those named, so that one the Riven brings stays itself (Electricity beside Heat makes Radiation).
  const PLAIN = [[], ['Cold', 'Toxin']];
  const ROUND = [[], ['Cold', 'Toxin'], ['Cold', 'Toxin', 'Heat'], ['Toxin', 'Electricity'], ['Toxin', 'Electricity', 'Heat'], ['Cold'], ['Toxin'], ['Electricity'], ['Heat']];

  // A plain damage build for a weapon with none of your own: the mods in o.start, then the mod that adds most, then the
  // next, until `slots` are full, then the arcane that adds most.
  // o: { build, start: [slot], mods, arcanes, conflicts(mods) -> [text], score(build) -> number }.
  function* standard(o) {
    const slots = o.slots || 7, start = o.start || [];
    let b = Object.assign({}, o.build, { mods: start.concat(new Array(8).fill(null)).slice(0, 8) }), now = o.score(b);
    for (let i = start.length; i < slots; i++) {
      let pick = null;
      for (const c of o.mods) {
        if (b.mods.some(x => x && x.mod === c.mod) || o.conflicts(b.mods.filter(Boolean).map(x => x.mod).concat(c.mod)).length) continue;
        const mods = b.mods.slice(); mods[i] = c;
        const t = Object.assign({}, b, { mods }), v = o.score(t);
        if (v > (pick ? pick.v : now * (1 + 1e-6))) pick = { v, t };
        yield;
      }
      if (!pick) break;
      b = pick.t; now = pick.v;
    }
    let arc = null;
    for (const c of o.arcanes || []) { const t = Object.assign({}, b, { arcane: c }), v = o.score(t); if (v > (arc ? arc.v : now)) arc = { v, t }; yield; }
    return arc ? arc.t : b;
  }

  // How many kinds of status a build keeps on an enemy at a time, on average: for each kind, the share of the time at least
  // one is there, from how often it comes and how long it lasts (chance hits, so 1 - e^-(rate x time)). parts: the
  // weapon's attacks as computeWeapon gives them; rules: PantheonStatus.RULES.
  function kindsUp(parts, rules) {
    const rate = {}, time = 1 + (parts[0].statusDuration || 0);
    for (const p of parts) {
      const hits = (p.multishot || 1) * (p.fireRate || 1);
      for (const [t, w] of Object.entries(p.statusWeights || {})) if (w > 0) rate[t] = (rate[t] || 0) + hits * (p.statusChance || 0) * w;
      for (const [t, n] of Object.entries(p.forcedProcs || {})) if (n > 0) rate[t] = (rate[t] || 0) + hits * n;
    }
    return Object.entries(rate).reduce((s, [t, n]) => s + (rules[t] ? 1 - Math.exp(-n * rules[t].duration * Math.max(0, time)) : 0), 0);
  }

  // Heavy attacks (2026-12-27): how often one comes, and at which combo. The player is taken to strike at the combo that
  // gives the most damage a second: soon, on what Initial Combo and efficiency give back, or later, after normal attacks
  // that build it up. WARFRAME Wiki, Melee Combo (read 2026-12-27): the multiplier goes up by one every 20 hits, to x12 at
  // 220; a heavy attack spends the combo but for its efficiency's share; Initial Combo is the least the counter falls to
  // when idle, is spent by a heavy attack too, and comes back at 40 a second. res: a computeWeapon result with heavy.
  // Returns the best one or two (the second only when about as good, for the fight to decide): [{ combo (the multiplier),
  // every (seconds from one heavy to the next), swing (the share of them spent on normal attacks) }]. AFTER is a guess: the game's data has no time for a heavy attack's movement after its hit. Not counted:
  // Tennokai, and more enemies than one.
  const REGROW = 40, FULL = 220, AFTER = 0.5;
  function heavyCycles(res) {
    const h = res.heavy, own = (h.windUp > 0 ? h.windUp : 1) + AFTER, first = Math.max(0, Math.min(FULL, h.initialCombo || 0));
    const m = res.meleeExtra || {}, hits = (res.fireRate || 0) * (res.multishot || 1) * (res.strikeFactor || 1), perSecond = hits * (m.comboPerHit || 1);
    // (which combo is best is told by the damage before armour and statuses: a heavy's hit grows with the combo)
    const step = h.perHit / h.combo * h.avgCrit, normal = (res.perShot || 0) * (res.avgCrit || 1) * hits;
    const all = [];
    for (let count = 0; count <= FULL; count += 20) {
      const kept = Math.floor(count * (h.efficiency || 0)), grown = Math.max(0, Math.min(first, count) - kept) / REGROW, more = count - Math.max(kept, first);
      if (more > 0 && !(perSecond > 0)) break;
      const swing = Math.max(0, grown - own) + (more > 0 ? more / perSecond : 0), every = own + swing, combo = 1 + count / 20, worth = (combo * step + swing * normal) / every;
      all.push({ combo, every, swing: swing / every, worth });
    }
    all.sort((x, y) => y.worth - x.worth);
    return all.slice(0, 2).filter(c => c.worth >= 0.85 * all[0].worth);
  }
  // The heavies and the swings between them as two attacks for PantheonStatus.simulate, both at the weapon's own rate (it
  // takes one rate for all) with their share of hits. A heavy's statuses are taken to grow with the heavy as its hit does:
  // the wiki's pages don't say, players' heavy builds rest on it.
  function heavyParts(res, cycle) {
    const h = res.heavy, k = res.perShot > 0 ? h.perHit / res.perShot : 0, rate = res.fireRate || 1, scaled = {};
    for (const [t, v] of Object.entries(res.perType || {})) scaled[t] = v * k;
    return [Object.assign({}, res, { perType: scaled, perShot: h.perHit, baseTotal: (res.baseTotal || 0) * k, critChance: h.critChance, avgCrit: h.avgCrit, multishot: 1 / cycle.every / rate, strikeFactor: 1 }),
      Object.assign({}, res, { multishot: (res.multishot || 1) * cycle.swing })];
  }

  // A build made better by changing one mod at a time, as long as that helps (two rounds at most). Mods are chosen one
  // after another in standard, and an early choice can be the wrong one once the rest is there.
  // (Only the 24 mods that add most to the finished build are tried, which takes a quarter of the time.)
  function* improve(o, build) {
    let b = build, now = o.score(b);
    const has = c => b.mods.some(x => x && x.mod === c.mod), list = [];
    for (const c of o.mods) { if (!has(c)) list.push({ c, v: o.score(Object.assign({}, b, { mods: b.mods.filter(Boolean).concat(c) })) }); yield; }
    const few = list.sort((x, y) => y.v - x.v).slice(0, 24).map(x => x.c).concat(b.mods.filter(Boolean));
    for (let round = 0; round < 2; round++) {
      const before = now;
      for (let i = 0; i < b.mods.length; i++) {
        if (!b.mods[i]) continue;
        let pick = null;
        for (const c of few) {
          if (has(c) || o.conflicts(b.mods.filter((x, j) => x && j !== i).map(x => x.mod).concat(c.mod)).length) continue;
          const mods = b.mods.slice(); mods[i] = c;
          const t = Object.assign({}, b, { mods }), v = o.score(t);
          if (v > (pick ? pick.v : now * 1.005)) pick = { v, t };
          yield;
        }
        if (pick) { b = pick.t; now = pick.v; }
      }
      if (now <= before) break;
    }
    return b;
  }

  // The plain builds round each choice of elements: [build], the best first; those far behind it are left out.
  // o as for standard, with elementOf(slot) -> the one element a mod gives ('' for none or several) and
  // givesElement(slot) -> whether it gives any; rounds: other elements to build round than ROUND's and PLAIN's.
  function* builds(o) {
    const lead = {}, out = [];
    for (const c of o.mods) {
      const e = o.elementOf(c);
      if (!e) continue;
      const mods = new Array(8).fill(null); mods[0] = c;
      const v = o.score(Object.assign({}, o.build, { mods })); yield;
      if (!lead[e] || v > lead[e].v) lead[e] = { v, c };
    }
    const gives = o.givesElement || (c => !!o.elementOf(c)), without = o.mods.filter(c => !gives(c));
    for (const round of o.rounds || ROUND.concat(PLAIN)) {
      if (round.some(e => !lead[e])) continue;
      const b = yield* standard(Object.assign({}, o, { start: round.map(e => lead[e].c) }, PLAIN.indexOf(round) >= 0 ? { mods: without } : null));
      out.push({ b, v: o.score(b), plain: PLAIN.indexOf(round) >= 0 });
    }
    // The leading builds are made better: the best three, and the best without elements, where a Riven's own fits.
    out.sort((x, y) => y.v - x.v);
    for (const x of out.filter((x, i) => i < 3 || x === out.find(y => y.plain))) { x.b = yield* improve(x.plain ? Object.assign({}, o, { mods: without }) : o, x.b); x.v = o.score(x.b); }
    out.sort((x, y) => y.v - x.v);
    // (two rounds can end in the same mods)
    const seen = {}, names = b => b.mods.filter(Boolean).map(c => c.mod.uniqueName).sort().join();
    const kept = out.filter(x => { const k = names(x.b), first = !seen[k]; seen[k] = true; return first && x.v >= 0.35 * out[0].v; }).map(x => x.b);
    // The best build once more for each of its element mods, with the best other mod in its place: whoever has a Riven with
    // an element makes room for it. Else an element that spoils a mix looked like a loss.
    const top = kept[0], room = [];
    for (let i = 0; i < top.mods.length; i++) {
      if (!top.mods[i] || !gives(top.mods[i])) continue;
      let pick = null;
      for (const c of without) {
        const rest = top.mods.filter((x, j) => x && j !== i);
        if (rest.some(x => x.mod === c.mod) || o.conflicts(rest.map(x => x.mod).concat(c.mod)).length) continue;
        const mods = top.mods.slice(); mods[i] = c;
        const t = Object.assign({}, top, { mods }), v = o.score(t);
        if (!pick || v > pick.v) pick = { v, t };
        yield;
      }
      if (pick) room.push(pick.t);
    }
    return kept.concat(room);
  }

  // The mark in words.
  function word(mark) { return mark == null ? '' : mark >= 80 ? 'very well' : mark >= 55 ? 'well' : mark >= 30 ? 'partly' : 'poorly'; }

  const api = { best, judge, spliced, standard, improve, kindsUp, heavyCycles, heavyParts, builds, word, apart, ROUND };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRivenSuit = api;
})(typeof window !== 'undefined' ? window : globalThis);
