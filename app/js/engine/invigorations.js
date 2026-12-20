// Predicted Helminth invigoration offers, and how far to trust them (PantheonInvigorations, sessions s47, s57).
// (s57, the owner: "Add the prediction natively to Pantheon, and make it so it automatically updates when the game
// adds a new warframe.") Pantheon works the offers out itself, on this PC: `predict` rolls them as the game does,
// from the week, a checksum of the player's name and last week's three offers, over the Warframes in Digital
// Extremes' own game data (ExportWarframes), which Pantheon refreshes when the game updates, so a new Warframe joins
// the draw by itself. The method is the one browse.wf worked out and published (calamity-inc/wf.browse.oracle,
// invigorations.pluto, read 2026-12-06); written again here, not copied. browse.wf's own answer was wrong twice
// because its copy of the game data lacked Narin; with DE's current data the same method gave what the game offered
// both weeks (pantheon-notes/developer/invigoration-misses.md).
// The owner's condition for any prediction (2026-11-27): "Always check it against what you can actually see and warn
// the player if the data is inconsistent, and use previous data to vet if the invigoration prediction is accurate."
// Pure. Input to `judge`: the helper's answer to /api/invigorations:
//   { week (the game's week now), setting 'on' | 'off', hasName, nameCrc (CRC-32 of the name, or null),
//     account: { week, offers: [3 game ids] },
//     weeks: { "<week>": { actual: [3 ids] | null, seenAt,
//       native: { suits, offensive, utility, from, at } | null     (Pantheon's own, kept before its week),
//       predicted: { suits, offensive, utility, askedAt, from, peek } | null } } }   (browse.wf's, when asked)
'use strict';

(function () {
  const WEEK_ZERO_MS = 1391990400000, WEEK_MS = 604800000;
  function same(a, b) { return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.slice().sort().join('|') === b.slice().sort().join('|'); }
  function weekOf(ms) { return Math.floor((ms - WEEK_ZERO_MS) / WEEK_MS); }

  // --- The roll -------------------------------------------------------------------------------------------------
  // The game's random numbers: a 64-bit linear congruential generator; a fraction is 24 bits of its high word, and
  // the sums and products are single-precision floats (Math.fround), as the game's script does them.
  const MASK = (1n << 64n) - 1n, MUL = 0x5851F42D4C957F2Dn, ADD = 0x14057B7EF767814Fn;
  function rng(seed) {
    let s = BigInt.asUintN(64, BigInt(seed));
    const step = () => { s = (MUL * s + ADD) & MASK; return Number((s >> 32n) & 0xFFFFFFFFn); };
    return {
      fraction() { const hi = step(); return Math.fround(Math.fround(Math.fround(Math.fround((hi >>> 6) & 0xFFFFFF) * Math.fround(0.000000059604645)) * Math.fround(1)) + 0); },
      int(min, max) { if (max === min) return min; const hi = step(); return min + ((hi & 0x3FFFFFFF) % (max - min + 1)); }
    };
  }
  // n different items by weight; each one drawn leaves the draw.
  function draw(r, items, n) {
    const left = items.map(x => ({ id: x.id, weight: x.weight })), out = [];
    let total = left.reduce((t, x) => t + x.weight, 0);
    for (let i = 0; i < n; i++) {
      let v = r.fraction() * total;
      for (let j = 0; j < left.length; j++) {
        if (v < left[j].weight) { out.push(left[j].id); total -= left[j].weight; left.splice(j, 1); break; }
        v -= left[j].weight;
      }
    }
    return out;
  }
  const OFFENSIVE = ['PowerStrength', 'PowerRange', 'PowerDuration', 'MeleeDamage', 'PrimaryDamage', 'SecondaryDamage', 'PrimaryCritChance', 'SecondaryCritChance', 'MeleeCritChance']
    .map(x => '/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigoration' + x);
  const UTILITY = ['PowerEfficiency', 'MovementSpeed', 'ParkourSpeed', 'Health', 'Energy', 'StatusResistance', 'ReloadSpeed', 'HealthRegen', 'Armor', 'Jumps', 'EnergyRegen']
    .map(x => '/Lotus/Upgrades/Invigorations/Utility/UtilityInvigoration' + x);
  // (Hildryn and Lavos use no energy: with either offered, the energy buffs are left out of the utility draw.)
  const NO_ENERGY = ['/Lotus/Powersuits/IronFrame/IronFrameBaseSuit', '/Lotus/Powersuits/Alchemist/AlchemistBaseSuit'];

  // The Warframes in the draw, in the game's order, from DE's ExportWarframes rows (in the file's order): each
  // Warframe once (its base id, the rows' parentName; a Prime shares it), the file's order reversed, Excalibur first,
  // Excalibur Umbra left out. A Warframe DE adds to the file is in the next draw.
  function pool(exportRows) {
    const ids = [];
    for (const row of exportRows || []) {
      const p = row && row.productCategory === 'Suits' && typeof row.parentName === 'string' ? row.parentName : '';
      if (p && p !== '/Lotus/Powersuits/Excalibur/DarkExcalibur' && !ids.includes(p)) ids.unshift(p);
    }
    const first = '/Lotus/Powersuits/Excalibur/ExcaliburBaseSuit';
    return [first].concat(ids.filter(id => id !== first));
  }

  // The offers for a week. nameCrc: CRC-32 of the in-game name (the text before "#"); before: the three Warframes
  // offered the week before (they cannot come again); suits: pool(). Returns { suits, offensive, utility } or null
  // (no name, no Warframes, or a Warframe offered before that the game data does not have: it is out of date).
  function predict(nameCrc, week, before, suits) {
    if (!Number.isInteger(nameCrc) || nameCrc < 0 || !Number.isInteger(week) || !Array.isArray(suits) || suits.length < 4) return null;
    const prev = Array.isArray(before) ? before : [];
    if (prev.some(id => !suits.includes(id))) return null;
    const r0 = rng(week), mix = r0.int(1, 1000000);
    const r = rng(Math.trunc(Math.fround(Math.fround(nameCrc) + Math.fround(mix))));
    const picked = draw(r, suits.map(id => ({ id, weight: prev.includes(id) ? 0 : 1 })), 3);
    const offensive = draw(r, OFFENSIVE.map(id => ({ id, weight: 1 })), 3);
    const noEnergy = picked.some(id => NO_ENERGY.includes(id));
    const utility = draw(r, UTILITY.filter(id => !(noEnergy && /UtilityInvigoration(Energy|EnergyRegen)$/.test(id))).map(id => ({ id, weight: 1 })), 3);
    return { suits: picked, offensive, utility };
  }

  // --- Checking it ----------------------------------------------------------------------------------------------
  // Every week whose offers the account showed, held against Pantheon's prediction for it: the one kept before the
  // week came ('kept'), else worked out afterwards from the week before's offers ('afterwards', when `rework` is
  // given; it uses today's Warframe list, so a week before a Warframe was added can come out wrong).
  function record(weeks, rework) {
    const keys = Object.keys(weeks || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b), rows = [];
    for (const w of keys) {
      const e = weeks[String(w)], actual = e && Array.isArray(e.actual) && e.actual.length === 3 ? e.actual : null;
      if (!actual) continue;
      let said = null, how = '';
      if (e.native && Array.isArray(e.native.suits) && e.native.suits.length === 3) { said = e.native.suits; how = 'kept'; }
      else if (rework) {
        const before = weeks[String(w - 1)], from = before && Array.isArray(before.actual) && before.actual.length === 3 ? before.actual : null;
        const p = from ? rework(w, from) : null;
        if (p) { said = p.suits; how = 'afterwards'; }
      }
      if (said) rows.push({ week: w, how, right: same(said, actual), predicted: said.slice(), actual: actual.slice() });
    }
    const kept = rows.filter(r => r.how === 'kept');
    return { rows, checked: rows.length, right: rows.filter(r => r.right).length, wrong: rows.filter(r => !r.right).length,
      kept: kept.length, keptRight: kept.filter(r => r.right).length, last: rows.length ? rows[rows.length - 1] : null };
  }

  // What to show and what to warn about.
  //   opts.suitName(id) -> "Volt" (or '' when the game data does not know it); opts.buffName(id) -> "+200% Ability
  //   Strength"; opts.suits: pool() of the game data (no prediction without it).
  // Returns { now: { week, offers, weeksOld }, target: { week, when: 'next week' | 'this week' } | null,
  //   prediction: { suits: [{ id, name, offensive, utility }], from, kept } | null, whyNone,
  //   browse: { suits: [names], askedAt, agrees } | null, canAsk, whyNot, record,
  //   trust: 'none' | 'unproven' | 'proven' | 'mixed' | 'broken', trustText, warnings: [text] }.
  function judge(state, opts) {
    const o = opts || {}, s = state || {}, weeks = s.weeks || {};
    const suitName = id => (o.suitName && o.suitName(id)) || '';
    const buffName = id => (o.buffName && o.buffName(id)) || String(id || '').split('/').pop().replace(/^(Offensive|Utility)Invigoration/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    const nameOr = id => suitName(id) || String(id || '').split('/').pop().replace(/BaseSuit$/, '');
    const acc = s.account || {}, offers = Array.isArray(acc.offers) ? acc.offers : [];
    const haveOffers = offers.length === 3 && Number.isFinite(Number(acc.week)) && acc.week != null;
    const weeksOld = haveOffers ? Math.max(0, Number(s.week) - Number(acc.week)) : 0;
    const crc = Number.isInteger(s.nameCrc) ? s.nameCrc : null, suits = Array.isArray(o.suits) ? o.suits : [];
    const rework = crc != null && suits.length ? (w, from) => predict(crc, w, from, suits) : null;
    const warnings = [];
    const out = { now: { week: haveOffers ? Number(acc.week) : null, offers: offers.map(id => ({ id, name: nameOr(id) })), weeksOld }, target: null, prediction: null, whyNone: '',
      browse: null, canAsk: false, whyNot: '', record: record(weeks, rework), trust: 'none', trustText: '', warnings };

    if (!haveOffers) { out.whyNone = 'Your account shows no three invigoration offers yet. Open the Helminth\'s Invigorations in the game once, then pass a loading screen.'; out.whyNot = out.whyNone; return finish(out); }
    const targetWeek = weeksOld === 0 ? Number(acc.week) + 1 : Number(s.week);
    out.target = { week: targetWeek, when: weeksOld === 0 ? 'next week' : 'this week' };
    if (weeksOld > 1) warnings.push('Your account\'s offers are ' + weeksOld + ' weeks old. The prediction takes them as last week\'s; if the game rolled offers in between, it will be wrong.');
    // browse.wf, only when asked (it needs the name sent to it).
    if (s.setting !== 'on') out.whyNot = 'Asking browse.wf is off.';
    else if (!s.hasName) out.whyNot = 'Pantheon does not know your in-game name yet.';
    else out.canAsk = true;

    // Pantheon's own.
    const from = offers;
    if (crc == null) out.whyNone = 'Pantheon needs your in-game name to work the offers out: type it below. (It finds it by itself in the game’s log once mission tracking is on and you have played, or from your public profile.)';
    else if (!suits.length) out.whyNone = 'The game data is not loaded yet.';
    else {
      const p = predict(crc, targetWeek, from, suits);
      if (!p) out.whyNone = 'Your offers include a Warframe Pantheon\'s game data does not have yet (' + from.filter(id => !suits.includes(id)).map(nameOr).join(', ') + '). It will be in the next game-data update.';
      else {
        const kept = weeks[String(targetWeek)] && weeks[String(targetWeek)].native;
        out.prediction = { from: from.slice(), kept: !!(kept && same(kept.from, from) && same(kept.suits, p.suits)), suits: p.suits.map((id, i) => ({ id, name: nameOr(id), known: !!suitName(id), offensive: buffName(p.offensive[i]), utility: buffName(p.utility[i]) })),
          raw: p };
        if (kept && same(kept.from, from) && !same(kept.suits, p.suits)) warnings.push('Pantheon now works out other Warframes for this week (' + p.suits.map(nameOr).join(', ') + ') than it did before (' + kept.suits.map(nameOr).join(', ') + '): the game data has changed since, probably a new Warframe.');
      }
    }
    const asked = weeks[String(targetWeek)] && weeks[String(targetWeek)].predicted;
    if (asked && Array.isArray(asked.suits) && asked.suits.length === 3 && same(asked.from, from)) {
      out.browse = { suits: asked.suits.map(nameOr), askedAt: Number(asked.askedAt) || 0, agrees: out.prediction ? same(asked.suits, out.prediction.raw.suits) : null };
    }
    // The prediction for the week of the account's current offers, held against them.
    const mine = out.record.rows.find(r => r.week === Number(acc.week));
    if (mine && !mine.right) warnings.push('Pantheon\'s prediction for the week of your current offers did not come true: it said ' + mine.predicted.map(nameOr).join(', ') + ', the game offered ' + offers.map(nameOr).join(', ') + '. Do not rely on the next one.');
    return finish(out);
  }

  function finish(out) {
    const r = out.record;
    if (!r.checked) {
      out.trust = out.prediction ? 'unproven' : 'none';
      out.trustText = 'Not checked yet: no week your account recorded can be held against it. Pantheon keeps this prediction and checks it when its week comes.';
    } else if (!r.wrong) {
      out.trust = 'proven';
      out.trustText = 'Matched the game every week your account recorded (' + r.checked + ' week' + PantheonFormat.s(r.checked) + (r.kept ? ', ' + r.kept + ' of them predicted before the week came' : ', worked out afterwards; none predicted ahead yet') + ').';
    } else {
      out.trust = r.last && !r.last.right ? 'broken' : 'mixed';
      out.trustText = r.wrong + ' of ' + r.checked + ' weeks your account recorded did not match' + (r.last && !r.last.right ? ', the latest among them' : '') + '. Treat this as a guess.';
      if (!out.warnings.some(w => /did not come true/.test(w))) out.warnings.push(out.trustText);
    }
    return out;
  }

  const api = { judge, record, same, predict, pool, weekOf, OFFENSIVE, UTILITY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonInvigorations = api;
})();
