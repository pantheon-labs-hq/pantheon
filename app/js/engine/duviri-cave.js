// Duviri's Cave (PantheonDuviriCave, 2026-12-16): the Warframes and weapons Teshin's Cave offers in a Spiral, worked out
// ahead from the Spiral's seed and the account's own gear. Pure: no page, no clock of its own. As asked: "flesh out the
// predictor and build it in to pantheon".
//
// How the game draws them (found from 27 offers the game wrote in its log and the account copies beside them; checked
// ahead on a Spiral before its offers were opened: the seed, the 5 Warframes and the 8 weapons all as worked out):
// - Each Spiral (2 hours, the mood's) has a seed: Spiral * 9269758696877668640 + 11056593312249930637, mod 2^64.
// - Each successful Duviri run in the Spiral moves it on by 24 steps of the generator below and rolls the offers anew
//   (the account's DuviriInfo.NumCompletions counts them, from 0 at the Spiral's start); an abort moves nothing.
// - The generator is a 64-bit LCG (state = 0x5851f42d4c957f2d * state + 0x14057b7ef767814f): a whole number from lo to
//   hi takes the state's bits 32-61 modulo the count, a fraction its bits 38-61 over 2^24 (the same draws as the
//   open-source SpaceNinjaServer's SRng, which the game's own seed values fit).
// - Each category's list is the account's own items of it in the inventory's order (the order they were got), one
//   entry each; modular weapons (Kitguns, Zaws), the Drifter's own melee and Arch-guns are not in it. A pick takes
//   one at random, and every item of its family (a Warframe and its Prime, a weapon and its Prime, Wraith, Vandal,
//   Kuva, Tenet, Prisma ... versions) leaves the list.
// - Warframes: a draw of 0..2, three picks, a draw of 0..1 (r), a pick, then the fifth pick with one fraction drawn
//   before it (r = 1) or after it (r = 0).
// - Weapons: a draw of 0..2 (which category leads the second round), a draw of 0..2 (which first-round pick has an
//   unowned chance), then primary, secondary, melee; the second round (the led category, then the other two in that
//   order); melee; and a gun (the one that did not lead round 2, drawn between the two when both could be).
//   A primary or melee pick after the first round, and the chosen first-round pick, first draws a fraction: under
//   0.05 it is an item the account does not own (seen: the Sentient Vondar and Dabormu).
// Which version of a family is shown: a weapon with an Incarnon adapter, else the last got of its variants proper
// (Prime, Vandal, Wraith, Kuva, Tenet...), else the last got: all 155 picks of families owned more than once; a pick
// left to the order got among two or more (sure: false) is marked, as the rule rests on few such cases; how an account owning few items fares (the unowned chance may draw from more items); the offers
// below Mastery Rank 6 (a fixed list of 12 Warframes, the wiki says) and with fewer than 5 and 8 offers (the Drifter's
// Opportunity intrinsic below rank 8 and 7), which may draw otherwise.
'use strict';

(function (global) {
  const HOUR = 3600000, SPIRAL_MS = 2 * HOUR, SPIRAL_FROM = 52000;
  const MOODS = ['Sorrow', 'Fear', 'Joy', 'Anger', 'Envy'];
  const M64 = (1n << 64n) - 1n, MUL = 0x5851f42d4c957f2dn, ADD = 0x14057b7ef767814fn;
  const SEED_MUL = 9269758696877668640n, SEED_ADD = 11056593312249930637n;
  const STEPS_PER_RUN = 24, UNOWNED_CHANCE = 0.05;
  // The inventory's list for each of the game's categories (its log's numbers: 3 Warframe, 1 primary, 0 secondary, 5 melee).
  const LISTS = { 3: 'Suits', 1: 'LongGuns', 0: 'Pistols', 5: 'Melee' };
  const LEFT_OUT = /SolarisUnited\/(Primary|Secondary)\/LotusModular|Ostron\/Melee\/LotusModularWeapon|DrifterTazer|Tenno\/Bayonet\//;
  // Offered to an account that does not own them (the log's "unowned Cave selection"); a category with none draws no chance.
  const UNOWNED = { 1: ['/Lotus/Weapons/Sentients/SentBryskoShotgun/SentBryskoShotgunPlayer'], 0: [], 5: ['/Lotus/Weapons/Sentients/SentEntTonfa/SentEntTonfaWeapon'] };
  const VERSION_WORDS = /^(Prisma|Kuva|Tenet|Coda|Dex|Mara|Rakta|Sancti|Secura|Synoid|Telos|Vaykor|Carmine|Ceti)\s+/;
  const SAME_FAMILY = { 'Pangolin Sword': 'Pangolin' };
  const VARIANT = /\s(Prime|Vandal|Wraith)$|^(Kuva|Tenet|Coda|Sancti|Synoid|Telos|Vaykor|Secura|Rakta|Carmine|Mara|Ceti)\s/;

  function spiralAt(ms) { return Math.floor((ms - SPIRAL_FROM) / SPIRAL_MS); }
  function spiralStart(spiral) { return spiral * SPIRAL_MS + SPIRAL_FROM; }
  function mood(spiral) { return MOODS[((spiral % 5) + 5) % 5]; }
  function step(s) { return (MUL * s + ADD) & M64; }
  // The seed the game writes for the Spiral's offers after `runs` successful runs in it (a decimal string).
  function seed(spiral, runs) {
    let s = (BigInt(spiral) * SEED_MUL + SEED_ADD) & M64;
    for (let i = 0; i < (runs || 0) * STEPS_PER_RUN; i++) s = step(s);
    return s;
  }
  function rng(start) {
    let s = BigInt(start), n = 0;
    return {
      int(lo, hi) { if (hi === lo) return lo; s = step(s); n++; return lo + (Number(s >> 32n) & 0x3fffffff) % (hi - lo + 1); },
      fraction() { s = step(s); n++; return (Number(s >> 38n) & 0xffffff) * 0.000000059604645; },
      get draws() { return n; }
    };
  }

  // The family an item belongs to: a Warframe's folder; a weapon's name less its version words.
  function family(path, nameOf) {
    const p = String(path || '');
    if (p.startsWith('/Lotus/Powersuits/')) return p.split('/')[3] || p;
    const n = nameOf ? nameOf(p) : '';
    if (!n) return p;
    const f = String(n).replace(/^MK1-/, '').replace(/<[^>]+>\s*/, '').replace(/\s+(Prime|Vandal|Wraith|Umbra)$/, '').replace(VERSION_WORDS, '').trim();
    return SAME_FAMILY[f] || f;
  }

  // Each category's list from an inventory: { 3: [path...], 1: [...], 0: [...], 5: [...], incarnon: [path...] }:
  // incarnon, the weapons with an Incarnon Genesis adapter installed (an entry's Features bit 512).
  const INCARNON = 512;
  function pools(inv) {
    const out = {}, incarnon = new Set();
    for (const c of Object.keys(LISTS)) {
      const seen = new Set(), list = [];
      for (const x of Array.isArray(inv && inv[LISTS[c]]) ? inv[LISTS[c]] : []) {
        const t = x && x.ItemType;
        if (typeof t !== 'string' || seen.has(t) || LEFT_OUT.test(t)) continue;
        seen.add(t); list.push(t);
      }
      for (const x of Array.isArray(inv && inv[LISTS[c]]) ? inv[LISTS[c]] : []) if (x && typeof x.ItemType === 'string' && (Number(x.Features) & INCARNON)) incarnon.add(x.ItemType);
      out[c] = list;
    }
    out.incarnon = Array.from(incarnon);
    return out;
  }

  // The offers from a seed and the lists. nameOf(path) gives an item's name (for the weapons' families).
  // Returns { warframes: [{ path, family, versions }], weapons: [{ category, path, family, owned, versions }], draws }:
  // versions is how many of the family the account owns (more than 1: another version may be the one shown).
  function roll(start, lists, nameOf) {
    const r = rng(start), left = {}, fam = new Map(), incarnon = new Set(lists && lists.incarnon || []);
    const famOf = p => { if (!fam.has(p)) fam.set(p, family(p, nameOf)); return fam.get(p); };
    for (const c of Object.keys(LISTS)) left[c] = (lists && lists[c] || []).slice();
    const unowned = {}, offered = new Set();
    for (const c of Object.keys(UNOWNED)) unowned[c] = UNOWNED[c].filter(p => !(lists && lists[c] || []).includes(p));
    const pick = (c, chance) => {
      if (chance && unowned[c] && unowned[c].length && r.fraction() < UNOWNED_CHANCE) {
        // An unowned item offered already in this roll is not offered again: the pick falls to the account's own list
        // (the chance is still drawn, as the offers the game wrote need; no roll seen had one twice).
        const p = unowned[c][r.int(0, unowned[c].length - 1)];
        if (!offered.has(p)) { offered.add(p); return { path: p, family: famOf(p), owned: false, versions: 0 }; }
      }
      const list = left[c];
      if (!list.length) return null;
      const f = famOf(list[r.int(0, list.length - 1)]);
      const members = list.filter(p => famOf(p) === f);
      // A Warframe's shown version is its Prime or Umbra (any but the base, whose file is named as its folder); a
      // weapon's, one with an Incarnon adapter if any (as asked: "If there's a variant of a weapon in my inventory that
      // has the incarnon adapter, that one will take precedence"; so in all 37 such picks the game wrote), else the
      // last got of its variants proper (Prime, Vandal, Wraith; Kuva, Tenet, Coda and the syndicates' versions), else
      // the last got (the base, MK1-, Dex and Prisma count alike): so in all 155 picks the game wrote of families
      // owned more than once (a Prime over a base got later, a Wraith over a Prisma, a Prisma over a base got before it).
      const withAdapter = members.filter(p => incarnon.has(p)), proper = members.filter(p => VARIANT.test(nameOf ? nameOf(p) : ''));
      const pickFrom = withAdapter.length ? withAdapter : proper.length ? proper : members;
      let shown = pickFrom[pickFrom.length - 1];
      if (String(c) === '3') { const notBase = members.filter(p => !/\/(\w+)\/\1$/.test(p)); if (notBase.length) shown = notBase[notBase.length - 1]; }
      left[c] = list.filter(p => famOf(p) !== f);
      return { path: shown, family: f, owned: true, versions: members.length, adapter: withAdapter.length > 0, sure: pickFrom.length === 1 || members.length === 1 };
    };
    const warframes = [];
    r.int(0, 2);
    for (let i = 0; i < 3; i++) warframes.push(pick(3, false));
    const late = r.int(0, 1);
    warframes.push(pick(3, false));
    if (late === 1) { r.fraction(); warframes.push(pick(3, false)); } else { warframes.push(pick(3, false)); r.fraction(); }
    const cats = [1, 0, 5], lead = r.int(0, 2), chanceAt = r.int(0, 2), weapons = [];
    const add = (c, chance) => { const w = pick(c, chance); if (w) weapons.push(Object.assign({ category: c }, w)); };
    for (let i = 0; i < 3; i++) add(cats[i], i === chanceAt);
    const round2 = [cats[lead]].concat(cats.filter((_, i) => i !== lead));
    for (const c of round2) add(c, c !== 0);
    add(5, true);
    const guns = [1, 0].filter(g => g !== round2[0]), gun = guns[r.int(0, guns.length - 1)];
    add(gun, gun !== 0);
    return { warframes: warframes.filter(Boolean), weapons, draws: r.draws };
  }

  // This Spiral's offers and the next ones'. opts: { inventory, nameOf, now, runs, runsAt, count }:
  // runs is the account's DuviriInfo.NumCompletions as copied at runsAt (ms); it counts for this Spiral only when the
  // copy was made in it. Returns [{ spiral, mood, from, to, runs, seed (string), warframes, weapons }].
  function forecast(opts) {
    const o = opts || {}, now = Number(o.now) || Date.now(), lists = pools(o.inventory), count = Math.max(1, Math.min(12, Number(o.count) || 5));
    const here = spiralAt(now), out = [];
    const runsHere = Number(o.runsAt) >= spiralStart(here) ? Math.max(0, Number(o.runs) || 0) : 0;
    for (let i = 0; i < count; i++) {
      const sp = here + i, runs = i === 0 ? runsHere : 0, s = seed(sp, runs), offers = roll(s, lists, o.nameOf);
      out.push({ spiral: sp, mood: mood(sp), from: spiralStart(sp), to: spiralStart(sp + 1), runs, seed: s.toString(), warframes: offers.warframes, weapons: offers.weapons });
    }
    return out;
  }

  const api = { spiralAt, spiralStart, mood, seed, rng, family, pools, roll, forecast, MOODS, STEPS_PER_RUN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDuviriCave = api;
})(typeof window !== 'undefined' ? window : globalThis);
