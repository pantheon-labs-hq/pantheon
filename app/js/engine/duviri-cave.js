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
// - Each category's list is the account's own items of it in the inventory's order, one entry each; modular weapons
//   (Kitguns, Zaws), the Drifter's own melee and Arch-guns are not in it. A pick takes one at random, and every item
//   of its family (a Warframe and its Prime, a weapon and its Prime, Wraith, Vandal, Kuva, Tenet, Prisma ...
//   versions; Dex Dakra is not Dakra Prime's) leaves the list. After Kullervo is picked the game draws once more, and
//   the Machete's version is drawn (CYCLES below).
// - Warframes: a draw of 0..2 (which first-round pick has an unowned chance), three picks, a draw of 0..1 (r), a pick,
//   then the fifth pick with one fraction drawn before it (r = 1) or after it (r = 0) (perhaps the Stalker's chance,
//   which the Drifter's Opportunity at rank 10 adds; drawn at rank 9 too).
// - Weapons: a draw of 0..2 (which category leads the second round), a draw of 0..2 (which first-round pick has an
//   unowned chance), then primary, secondary, melee; the second round (the led category, then the other two in that
//   order); melee; and a gun (the one that did not lead round 2, drawn between the two when both could be).
//   A pick with an unowned chance (the chosen first-round pick, a Warframe after the first round, a weapon after it
//   unless a secondary) first draws a fraction when the account lacks any family of that category: under 0.05 it is
//   the base version of a family it owns nothing of (so the Sentient Vondar and Dabormu, the only two for an account
//   owning nearly all; drawn among them by a whole number).
// Which version of a family is shown (as asked: "Item priority is not by order of acquisition, but by variant tier,
// excluding incarnon adapters"): a weapon with an Incarnon adapter first, then by tier: Prime; Kuva, Tenet, Coda;
// Vandal, Wraith, Carmine; the syndicates' versions, Ceti, Mara; Prisma, Dex; the base; MK1-. So in all 155 picks the
// game wrote of families owned more than once (a pick between two of one tier is marked as unsure). A Warframe's: its
// Prime or Umbra over the base.
// Accounts unlike the one this was found on (as asked: "you need to account for different account types with fewer
// items and lower opportunity ranks"); these follow the wiki and the draws above, and are not yet checked on an offer
// the game wrote (unchecked lists them):
// - fewer offers below Opportunity rank 8 (Warframes: 3, 4 from rank 4, 5 from rank 8) and 7 (weapons: 4, the first
//   round and the second round's lead; 6 from rank 2, the second round whole; 8 from rank 7): taken as the same draws
//   stopped early;
// - Mastery Rank 5 or below: the Warframes come from the wiki's fixed 12 (Excalibur, Frost, Mag, Mirage, Nezha, Oberon,
//   Protea, Rhino, Saryn, Styanax, Wukong, Volt);
// - many unowned families: the chance stays 0.05 (the wiki's "high chance" for them is not seen in it);
// - Opportunity rank 10: the Stalker may take a Warframe's place, which is not worked out.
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
  // Names that share a family word with an unrelated weapon: the game's families follow its own lineage (Mutalist and
  // Proboscis Cernos are their own, as their names already say). Dex Dakra is not Dakra Prime's (whose own line is the
  // Cronus sword's folder, and no base Dakra exists): the only such pair among the game's weapons, so in all 35 offers
  // the game wrote (one, 2026-12-15, picked Dakra Prime and was worked out wrong while the two were one family).
  const OWN_FAMILY = new Set(['Dex Dakra']);
  // Families whose version the game draws (Update 33.5, "The Seven Crimes of Kullervo", June 2023: "Weapons with
  // numerous variants will now properly cycle through those options", its example the Prisma Machete and the Machete
  // Wraith; as told: "Kullervo prime just came out, but I
  // don't own kullervo prime"). Not every family: the 155 picks of other families owned more than once drew nothing. Seen in the 35 offers the game wrote:
  // - Kullervo: a draw after his pick, in all 4 that held him (first, second or third), the one owned shown whatever it
  //   gave (perhaps over him and his Prime); no other Warframe, not Voruna, Styanax or Citrine, whose Primes the account
  //   also lacks.
  // - The Machete: a whole number over the versions owned, in the inventory's order, gives the one shown (Machete Wraith,
  //   the second of three, in its only offer; so the pick is marked unsure).
  const DRAWS_AFTER = new Set(['PaxDuviricus']);
  const CYCLES = new Set(['Machete']);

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
    if (OWN_FAMILY.has(String(n).replace(/<[^>]+>\s*/, '').trim())) return String(n).replace(/<[^>]+>\s*/, '').trim();
    const f = String(n).replace(/^MK1-/, '').replace(/<[^>]+>\s*/, '').replace(/\s+(Prime|Vandal|Wraith|Umbra)$/, '').replace(VERSION_WORDS, '').trim();
    return SAME_FAMILY[f] || f;
  }

  // Each category's list from an inventory: { 3: [path...], 1: [...], 0: [...], 5: [...], incarnon: [path...],
  // unowned: { 3, 1, 0, 5 }, counts: { warframes, weapons }, mastery, opportunity, unchecked: [words] }.
  // incarnon: the weapons with an Incarnon Genesis adapter installed (an entry's Features bit 512).
  // gameItems (optional: [{ path, name, category }], the game's Warframes and weapons, category 3/1/0/5): the unowned
  // lists from it (else the two Sentient weapons, where not owned) and the fixed Warframes below Mastery Rank 6.
  const INCARNON = 512;
  const LOW_MASTERY = ['Excalibur', 'Frost', 'Mag', 'Mirage', 'Nezha', 'Oberon', 'Protea', 'Rhino', 'Saryn', 'Styanax', 'Wukong', 'Volt'];
  const isBase = (path, name, category) => String(category) === '3' ? /\/(\w+)\/\1$/.test(path) : !TIER_WORD.test(name || '') && !/^MK1-/.test(name || '');
  function pools(inv, nameOf, gameItems) {
    const out = {}, incarnon = new Set();
    for (const c of Object.keys(LISTS)) {
      const seen = new Set(), list = [];
      for (const x of Array.isArray(inv && inv[LISTS[c]]) ? inv[LISTS[c]] : []) {
        const t = x && x.ItemType;
        if (typeof t !== 'string' || LEFT_OUT.test(t)) continue;
        if (Number(x.Features) & INCARNON) incarnon.add(t);
        if (!seen.has(t)) { seen.add(t); list.push(t); }
      }
      out[c] = list;
    }
    out.incarnon = Array.from(incarnon);
    const mastery = Number(inv && inv.PlayerLevel) || 0;
    const skills = inv && inv.PlayerSkills && typeof inv.PlayerSkills === 'object' ? inv.PlayerSkills : {};
    const opportunity = Math.max(0, Math.min(10, Number(skills.LPS_DRIFT_OPPORTUNITY) || 0));
    out.mastery = mastery; out.opportunity = opportunity;
    out.counts = { warframes: opportunity >= 8 ? 5 : opportunity >= 4 ? 4 : 3, weapons: opportunity >= 7 ? 8 : opportunity >= 2 ? 6 : 4 };
    const items = Array.isArray(gameItems) ? gameItems.filter(g => g && typeof g.path === 'string' && LISTS[g.category] && !LEFT_OUT.test(g.path)) : null;
    out.unowned = {};
    for (const c of Object.keys(LISTS)) {
      if (!items) { out.unowned[c] = (UNOWNED[c] || []).filter(p => !out[c].includes(p)); continue; }
      const owned = new Set(out[c].map(p => family(p, nameOf))), list = [], took = new Set();
      for (const g of items) {
        if (String(g.category) !== c) continue;
        const f = family(g.path, nameOf);
        if (owned.has(f) || took.has(f) || !isBase(g.path, g.name, c)) continue;
        took.add(f); list.push(g.path);
      }
      out.unowned[c] = list;
    }
    out.unchecked = [];
    if (mastery > 0 && mastery <= 5) {
      out.unchecked.push('Mastery Rank 5 or below');
      if (items) {
        const fixed = items.filter(g => String(g.category) === '3' && isBase(g.path, g.name, 3) && LOW_MASTERY.includes(String(g.name || '').replace(/^<[^>]+>\s*/, '')));
        const owned = new Set(out[3].map(p => family(p, nameOf)));
        out[3] = fixed.map(g => g.path);
        out.unowned[3] = [];
        out.ownedFixed = fixed.filter(g => owned.has(family(g.path, nameOf))).map(g => g.path);
      }
    }
    if (out.counts.warframes < 5 || out.counts.weapons < 8) out.unchecked.push('Opportunity rank ' + opportunity);
    if (opportunity >= 10) out.unchecked.push('the Stalker at Opportunity rank 10');
    if (out.unowned[3].length || [1, 0, 5].some(c => out.unowned[c].length > 1)) out.unchecked.push('gear not yet owned');
    return out;
  }

  // The tier of a weapon's version (higher is shown): Prime; Kuva, Tenet, Coda; Vandal, Wraith, Carmine; the syndicates'
  // versions, Ceti, Mara; Prisma, Dex; the base; MK1-.
  const TIER_WORD = /\s(Prime|Vandal|Wraith)$|^(Kuva|Tenet|Coda|Sancti|Synoid|Telos|Vaykor|Secura|Rakta|Carmine|Mara|Ceti|Prisma|Dex)\s/;
  function tier(name) {
    const n = String(name || '');
    if (/\sPrime$/.test(n)) return 6;
    if (/^(Kuva|Tenet|Coda)\s/.test(n)) return 5;
    if (/\s(Vandal|Wraith)$/.test(n) || /^Carmine\s/.test(n)) return 4;
    if (/^(Sancti|Synoid|Telos|Vaykor|Secura|Rakta|Ceti|Mara)\s/.test(n)) return 3;
    if (/^(Prisma|Dex)\s/.test(n)) return 2;
    if (/^MK1-/.test(n)) return 0;
    return 1;
  }

  // The offers from a seed and the lists (pools()). nameOf(path) gives an item's name (for the weapons' families).
  // Returns { warframes: [{ path, family, owned, versions, sure }], weapons: [{ category, ... }], draws }: versions is
  // how many of the family the account owns; sure is false where two of one tier could be the one shown.
  // (2026-12-18, page speed pass) Each item's family, kept with the lists it came from for as long as they live: the
  // Spiral Forecast rolls a month of Spirals (some 370) from one set of lists, and each roll worked every family out
  // again (a name and four patterns per item, many times a pick). Kept per nameOf too, as the family depends on it.
  const FAMILIES = new WeakMap();
  function familiesFor(lists, nameOf) {
    if (!lists || typeof lists !== 'object') return new Map();
    let k = FAMILIES.get(lists);
    if (!k || k.nameOf !== nameOf) FAMILIES.set(lists, k = { nameOf, fam: new Map() });
    return k.fam;
  }
  function roll(start, lists, nameOf) {
    const L = lists || {}, r = rng(start), left = {}, fam = familiesFor(lists, nameOf), incarnon = new Set(L.incarnon || []);
    const famOf = p => { if (!fam.has(p)) fam.set(p, family(p, nameOf)); return fam.get(p); };
    for (const c of Object.keys(LISTS)) left[c] = (L[c] || []).slice();
    const unowned = {}, offered = new Set(), fixedOwned = L.ownedFixed ? new Set(L.ownedFixed) : null;
    for (const c of Object.keys(LISTS)) unowned[c] = L.unowned ? (L.unowned[c] || []).slice() : (UNOWNED[c] || []).filter(p => !(L[c] || []).includes(p));
    const counts = L.counts || { warframes: 5, weapons: 8 };
    const pick = (c, chance) => {
      if (chance && unowned[c].length && r.fraction() < UNOWNED_CHANCE) {
        // An unowned item offered already in this roll is not offered again: the pick falls to the account's own list
        // (the chance is still drawn, as the offers the game wrote need; no roll seen had one twice).
        const p = unowned[c][r.int(0, unowned[c].length - 1)];
        if (!offered.has(p)) { offered.add(p); return { path: p, family: famOf(p), owned: false, versions: 0, sure: true }; }
      }
      const list = left[c];
      if (!list.length) return null;
      const f = famOf(list[r.int(0, list.length - 1)]);
      if (String(c) === '3' && DRAWS_AFTER.has(f)) r.fraction();
      const members = list.filter(p => famOf(p) === f);
      left[c] = list.filter(p => famOf(p) !== f);
      if (fixedOwned) return { path: members[0], family: f, owned: fixedOwned.has(members[0]), versions: 1, sure: true };
      if (String(c) === '3') {
        const notBase = members.filter(p => !/\/(\w+)\/\1$/.test(p)), from = notBase.length ? notBase : members;
        return { path: from[from.length - 1], family: f, owned: true, versions: members.length, sure: from.length === 1 };
      }
      // A weapon's: one with an Incarnon adapter (as asked: "If there's a variant of a weapon in my inventory that has
      // the incarnon adapter, that one will take precedence"; so in all 37 such picks), else the highest tier.
      const withAdapter = members.filter(p => incarnon.has(p));
      let from = withAdapter;
      if (!from.length && CYCLES.has(f)) {
        const p = members[r.int(0, members.length - 1)];
        return { path: p, family: f, owned: true, versions: members.length, adapter: false, sure: members.length === 1 };
      }
      if (!from.length) { const top = Math.max(...members.map(p => tier(nameOf ? nameOf(p) : ''))); from = members.filter(p => tier(nameOf ? nameOf(p) : '') === top); }
      return { path: from[from.length - 1], family: f, owned: true, versions: members.length, adapter: withAdapter.length > 0, sure: from.length === 1 };
    };
    const warframes = [], frameChanceAt = r.int(0, 2);
    for (let i = 0; i < 3; i++) warframes.push(pick(3, i === frameChanceAt));
    if (counts.warframes >= 4) {
      const late = r.int(0, 1);
      warframes.push(pick(3, true));
      if (counts.warframes >= 5) { if (late === 1) { r.fraction(); warframes.push(pick(3, true)); } else { warframes.push(pick(3, true)); r.fraction(); } }
      else r.fraction();
    }
    const cats = [1, 0, 5], lead = r.int(0, 2), chanceAt = r.int(0, 2), weapons = [];
    const add = (c, chance) => { const w = pick(c, chance); if (w) weapons.push(Object.assign({ category: c }, w)); };
    for (let i = 0; i < 3; i++) add(cats[i], i === chanceAt);
    const round2 = [cats[lead]].concat(cats.filter((_, i) => i !== lead));
    for (let i = 0; i < round2.length && 3 + i < counts.weapons; i++) add(round2[i], round2[i] !== 0);
    if (counts.weapons >= 8) {
      add(5, true);
      const guns = [1, 0].filter(g => g !== round2[0]), gun = guns[r.int(0, guns.length - 1)];
      add(gun, gun !== 0);
    }
    return { warframes: warframes.filter(Boolean), weapons, draws: r.draws };
  }

  // This Spiral's offers and the next ones'. opts: { inventory, nameOf, gameItems, now, runs, runsAt, count }:
  // runs is the account's DuviriInfo.NumCompletions as copied at runsAt (ms); it counts for this Spiral only when the
  // copy was made in it. Returns [{ spiral, mood, from, to, runs, seed (string), warframes, weapons, unchecked }].
  function forecast(opts) {
    const o = opts || {}, now = Number(o.now) || Date.now(), lists = pools(o.inventory, o.nameOf, o.gameItems), count = Math.max(1, Math.min(12, Number(o.count) || 5));
    const here = spiralAt(now), out = [];
    const runsHere = Number(o.runsAt) >= spiralStart(here) ? Math.max(0, Number(o.runs) || 0) : 0;
    for (let i = 0; i < count; i++) {
      const sp = here + i, runs = i === 0 ? runsHere : 0, s = seed(sp, runs), offers = roll(s, lists, o.nameOf);
      out.push({ spiral: sp, mood: mood(sp), from: spiralStart(sp), to: spiralStart(sp + 1), runs, seed: s.toString(), warframes: offers.warframes, weapons: offers.weapons, unchecked: lists.unchecked.slice() });
    }
    return out;
  }

  // --- The Spiral Forecast (Kairos's tab; as asked: "an entire calendar of predictions for any loadout") ---

  // A Spiral's offers after `runs` successful runs in it, from lists made once by pools().
  function rollAt(spiral, runs, lists, nameOf) { return roll(seed(spiral, runs), lists, nameOf); }
  // The Spirals that overlap [from, to) (ms), in order.
  function spiralsBetween(from, to) {
    const out = [];
    for (let s = spiralAt(from); spiralStart(s) < to; s++) out.push(s);
    return out;
  }

  // What the account has of each of its Warframes and weapons: path -> { rank, forma, adapter } (the best entry of a
  // path held twice). Rank from the item's affinity (1000 a rank squared for a Warframe, 500 for a weapon), up to 40
  // (describe() caps it at 30 but for the Kuva, Tenet and Coda weapons and the Paracesis).
  function ownedFacts(inv) {
    const out = new Map();
    for (const c of Object.keys(LISTS)) {
      for (const x of Array.isArray(inv && inv[LISTS[c]]) ? inv[LISTS[c]] : []) {
        const t = x && x.ItemType;
        if (typeof t !== 'string') continue;
        // (the one XP-to-rank rule, PantheonProgress.rankOf; its own formula when progress.js is not loaded)
        const per = c === '3' ? 1000 : 500, P = global.PantheonProgress;
        const rank = P && P.rankOf ? P.rankOf(Number(x.XP) || 0, per, 40) : Math.min(40, Math.floor(Math.sqrt((Number(x.XP) || 0) / per)));
        const f = { rank, forma: Math.max(0, Number(x.Polarized) || 0), adapter: (Number(x.Features) & INCARNON) !== 0 };
        const had = out.get(t);
        out.set(t, had ? { rank: Math.max(had.rank, f.rank), forma: Math.max(had.forma, f.forma), adapter: had.adapter || f.adapter } : f);
      }
    }
    return out;
  }

  // The version word of an item's name ('Prime', 'Vandal', 'Wraith', 'Umbra', 'Kuva', 'Tenet', 'Coda', 'Prisma', 'Dex',
  // 'MK1'), or ''.
  function version(name) {
    const n = String(name || '').replace(/<[^>]+>\s*/, '');
    const m = /\s(Prime|Vandal|Wraith|Umbra)$/.exec(n) || /^(Kuva|Tenet|Coda|Prisma|Dex|MK1)[\s-]/.exec(n);
    return m ? m[1] : '';
  }

  // An offer as the forecast shows it: { path, name, category (3 Warframe, 1 primary, 0 secondary, 5 melee), kind (the
  // wiki's weapon class, 'Warframe' for a Warframe), version, incarnon (its family has an Incarnon Genesis), adapter,
  // owned, rank, forma, mastered, sure }. ctx: { nameOf, kindOf(path) -> class, incarnon: Set of Incarnon families
  // (names), facts: ownedFacts(), mastered(path) -> true/false (the account's mastery; without it: owned at rank 30+) }.
  function describe(offer, category, ctx) {
    const c = ctx || {}, path = offer.path, name = String((c.nameOf && c.nameOf(path)) || path.split('/').pop()).replace(/<[^>]+>\s*/, '');
    const fam = offer.family || family(path, c.nameOf), f = c.facts ? c.facts.get(path) : null;
    return {
      path, name, category, kind: category === 3 ? 'Warframe' : String((c.kindOf && c.kindOf(path)) || ''), version: version(name),
      incarnon: category !== 3 && !!(c.incarnon && c.incarnon.has(fam)), adapter: !!(offer.adapter || (f && f.adapter)),
      owned: offer.owned !== false, rank: f ? Math.min(f.rank, /^(Kuva|Tenet|Coda)\s/.test(name) || name === 'Paracesis' ? 40 : 30) : 0, forma: f ? f.forma : 0,
      mastered: c.mastered ? !!c.mastered(path) : !!(f && f.rank >= 30), sure: offer.sure !== false
    };
  }
  // A whole roll described: { warframes: [...], weapons: [...], all: [...] } (all: the Warframes, then the weapons).
  function describeRoll(r, ctx) {
    const warframes = r.warframes.map(o => describe(o, 3, ctx)), weapons = r.weapons.map(o => describe(o, o.category, ctx));
    return { warframes, weapons, all: warframes.concat(weapons) };
  }

  // Whether an offer meets the filters: { names: [..], kinds: [..], versions: [..], incarnon: 'takes' | 'installed',
  // notOwned, notMastered }. Within a list any one is enough; every filter given must hold. No filter: false.
  function filtering(f) {
    const x = f || {};
    return !!((x.names && x.names.length) || (x.kinds && x.kinds.length) || (x.versions && x.versions.length) || x.incarnon || x.notOwned || x.notMastered);
  }
  function matches(item, f) {
    const x = f || {};
    if (!filtering(x)) return false;
    if (x.names && x.names.length && !x.names.includes(item.name)) return false;
    if (x.kinds && x.kinds.length && !x.kinds.includes(item.kind)) return false;
    if (x.versions && x.versions.length && !x.versions.includes(item.version)) return false;
    if (x.incarnon === 'takes' && !(item.incarnon && !item.adapter)) return false;
    if (x.incarnon === 'installed' && !item.adapter) return false;
    if (x.notOwned && item.owned) return false;
    if (x.notMastered && item.mastered) return false;
    return true;
  }
  // The offers of a described roll that meet the filters. With f.all and names, every named item must be in the roll
  // (else none counts).
  function rollMatches(described, f) {
    const hits = described.all.filter(i => matches(i, f));
    if (f && f.all && f.names && f.names.length > 1) {
      const have = new Set(described.all.map(i => i.name));
      if (!f.names.every(n => have.has(n))) return [];
    }
    return hits;
  }

  // A roll the game showed (the helper's /api/duviri/seen: { at, seed, picks: [{ path, category, owned }] }) placed by
  // its seed: { spiral, runs }, the Spiral near its time (the clock can be off near a turn) and the runs whose seed it
  // is (up to maxRuns, 30), or null when no seed fits (the formula would be wrong for it).
  function placeSeen(seen, maxRuns) {
    const want = String(seen && seen.seed || ''), at = Number(seen && seen.at);
    if (!want || !at) return null;
    const top = Math.max(0, Math.min(60, maxRuns == null ? 30 : maxRuns)), here = spiralAt(at);
    for (const sp of [here, here - 1, here + 1]) {
      let s = seed(sp, 0);
      for (let k = 0; k <= top; k++) {
        if (s.toString() === want) return { spiral: sp, runs: k };
        for (let i = 0; i < STEPS_PER_RUN; i++) s = step(s);
      }
    }
    return null;
  }
  // The game's offers against the forecast's roll (roll()): { same, missing: [paths forecast, not shown], extra:
  // [paths shown, not forecast] }. A roll written with no offers (a cached one: its seed alone) is the same.
  function compareSeen(picks, forecastRoll) {
    const shown = new Set((picks || []).map(x => x.path)), had = (forecastRoll.warframes || []).concat(forecastRoll.weapons || []).map(x => x.path);
    if (!shown.size) return { same: true, missing: [], extra: [] };
    const want = new Set(had);
    const missing = had.filter(x => !shown.has(x)), extra = [...shown].filter(x => !want.has(x));
    return { same: !missing.length && !extra.length, missing, extra };
  }
  // The game's offers as a roll (for describeRoll): Warframes (category 3), then the weapons, in the order written.
  function seenRoll(picks) {
    const ps = picks || [];
    return { warframes: ps.filter(x => Number(x.category) === 3).map(x => ({ path: x.path, owned: x.owned !== false })),
      weapons: ps.filter(x => Number(x.category) !== 3).map(x => ({ path: x.path, category: Number(x.category), owned: x.owned !== false })) };
  }

  const api = { spiralAt, spiralStart, mood, seed, rng, family, tier, pools, roll, forecast, rollAt, placeSeen, compareSeen, seenRoll, spiralsBetween, ownedFacts, version, describe, describeRoll, filtering, matches, rollMatches, MOODS, STEPS_PER_RUN, SPIRAL_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDuviriCave = api;
})(typeof window !== 'undefined' ? window : globalThis);
