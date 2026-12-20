// Lugh > Breadth (roadmap item 65, feature idea E4 "Samildanach breadth view"): which of the game's systems the
// account has not used yet, and what each would open for its builds ("Helminth: unused, an ability swap for any of
// your 30 Warframes"; "Railjack intrinsics: unused, nothing for Warframe or weapon builds"). Pure: it reads only the
// account Pantheon already builds (PantheonAccount.buildAccount: summary, arsenal, mods, rivens, kairos) and, where
// given, the Guided path's judgement of the unlock table (PantheonUnlocks.evaluate) to say whether an unused system is
// open to the player yet and what is still missing.
//
// Each system carries the wiki page it is read from, the line quoted from that page, the read date and the tag
// ([V]: the line was found on the page that day). The counts ("5 shard slots", "two arcanes") are the quoted lines'.
'use strict';

(function (global) {
  const READ = '2026-12-18';
  const W = page => 'https://wiki.warframe.com/w/' + page.replace(/ /g, '_');
  const src = (page, quote) => ({ url: W(page), page, quote, read: READ, tag: 'V' });

  // The systems, in the order the page lists them inside a state. area: where it counts. gate: the unlock table's
  // item for it (PantheonUnlocks ids: 'gate:<id>' or 'quest:<name>'), or null when nothing gates it. noBuilds: it
  // changes no Warframe or weapon build.
  const SYSTEMS = [
    { id: 'helminth', name: 'Helminth', area: 'Warframes', gate: 'gate:helminth',
      src: src('Helminth', 'The Helminth has the ability to replace Warframe Abilities with those of other Warframes, or unique abilities sourced from the Helminth itself.') },
    { id: 'shards', name: 'Archon Shards', area: 'Warframes', gate: 'gate:archon-hunt',
      src: src('Archon Shard', 'each Warframe has 5 available Shard slots.') },
    { id: 'arcanes', name: 'Warframe arcanes', area: 'Warframes', gate: null,
      src: src('Arcane Enhancement', 'A total of two Arcanes can be equipped on each Warframe, Operator, and Operator Amps') },
    { id: 'exilus', name: 'Exilus slots', area: 'Warframes', gate: null,
      src: src('Exilus Warframe Adapter', 'Fuses with a Warframe to unlock the Exilus Mod Slot.') },
    { id: 'umbra', name: 'Umbra Forma', area: 'Warframes and weapons', gate: null,
      src: src('Umbra Forma', 'Umbra Forma is a special variant of Forma that can be used to apply an Umbra Polarity to any Warframe, Melee Weapon, or Secondary Weapon') },
    { id: 'catalysts', name: 'Orokin Catalysts', area: 'Weapons', gate: null,
      src: src('Orokin Catalyst', 'An applied Orokin Catalyst will double the weapon\'s mod capacity.') },
    { id: 'incarnon', name: 'Incarnon weapons', area: 'Weapons', gate: 'gate:incarnon-genesis',
      src: src('Incarnon', 'Others require the installation of an Incarnon Genesis, which can be obtained through playing The Circuit in The Steel Path or purchased from Cavalero for platinum.') },
    { id: 'rivens', name: 'Riven mods', area: 'Weapons', gate: 'gate:riven',
      src: src('Riven Mods', 'Rivens can only be installed into a specific weapon and its variants') },
    { id: 'valence', name: 'Kuva, Tenet and Coda weapons', area: 'Weapons', gate: 'gate:kuva-lich',
      src: src('Valence Fusion', 'Valence Fusion is the merging of two similar Kuva Lich Weapons, Tenet Weapons, Coda Weapons, or Railjack Components and Armaments into one with superior stats.') },
    { id: 'focus', name: 'Focus schools', area: 'Operator', gate: 'gate:focus',
      src: src('Focus', 'Some abilities benefit the Operator or Warframe exclusively, while others can benefit both entities.') },
    { id: 'amps', name: 'Amps', area: 'Operator', gate: 'gate:cetus',
      src: src('Amp', 'Amps are special modular weapons used by Tenno Operators to enhance their combat capability, which can be acquired from The Quills and Vox Solaris.') },
    { id: 'companions', name: 'Companions', area: 'Companions and vehicles', gate: null,
      src: src('Companion', 'Companions are loyal personal allies to the Tenno.') },
    { id: 'archwing', name: 'Archwing', area: 'Companions and vehicles', gate: 'gate:archwing',
      src: src('Archwing', 'Archwing is an all-environment flight system of Orokin design used by a Tenno to fly and engage in combat in space') },
    { id: 'necramech', name: 'Necramechs', area: 'Companions and vehicles', gate: 'gate:necramech',
      src: src('Necramech', 'Necramechs are heavily armored, archaic war platforms that were designed by Father to fight against the encroaching Sentient forces.') },
    { id: 'lenses', name: 'Focus Lenses', area: 'Operator', gate: 'gate:focus', noBuilds: true,
      src: src('Focus Lens', 'Focus Lenses are special items that convert a specific percentage of Affinity earned on a fully leveled (Rank 30 or 40) gear item to Focus Points') },
    { id: 'railjack', name: 'Railjack intrinsics', area: 'Railjack and Duviri', gate: 'gate:railjack', noBuilds: true,
      src: src('Railjack/Intrinsics', 'Intrinsics is a skill point based system that determines how adept the player is in utilizing all the systems aboard their Railjack.') },
    { id: 'drifter', name: 'Drifter intrinsics', area: 'Railjack and Duviri', gate: 'quest:The Duviri Paradox', noBuilds: true,
      src: src('Drifter Intrinsics', 'Drifter Intrinsics are a skill point system to enhance the Drifter\'s prowess in Duviri.') }
  ];

  const plural = (n, one, many) => PantheonFormat.plural(n, one, many);   // (normalise step 8) format.js
  const has = (it, f) => Array.isArray(it.features) && it.features.includes(f);

  // What the account shows, read once: null where the account copy has no such part (an older copy, or none).
  function facts(account) {
    const a = account && typeof account === 'object' ? account : null;
    const ars = a && Array.isArray(a.arsenal) ? a.arsenal : null;
    const group = g => (ars || []).filter(x => x && x.group === g);
    const sum = (a && a.summary) || {};
    return {
      known: !!a, arsenalKnown: !!ars,
      frames: group('Warframes'), weapons: group('Primary').concat(group('Secondary'), group('Melee')),
      primary: group('Primary'), secondary: group('Secondary'), melee: group('Melee'),
      amps: group('Amp'), companions: group('Companion'), archwings: group('Archwing'), mechs: group('Necramech'),
      all: ars || [],
      subsumed: sum.helminth && Array.isArray(sum.helminth.subsumed) ? sum.helminth.subsumed.length : null,
      helminthBuilt: a && a.kairos && a.kairos.helminth != null ? !!a.kairos.helminth : null,
      focusWays: sum.focus && Array.isArray(sum.focus.ways) ? sum.focus.ways : null,
      intrinsics: Array.isArray(sum.intrinsics) ? sum.intrinsics : null,
      arcanesOwned: a && Array.isArray(a.mods) ? a.mods.filter(m => m && m.kind === 'Arcane').length : null,
      rivens: a && Array.isArray(a.rivens) ? a.rivens.length : null,
      veiled: a && Array.isArray(a.veiledRivens) ? a.veiledRivens.reduce((n, v) => n + (Number(v.count) || 0), 0) : null
    };
  }

  // A share of the items that can use a system: none -> unused; at least half -> used; else started.
  const byShare = (got, of) => got === 0 ? 'unused' : of > 0 && got * 2 >= of ? 'used' : 'started';
  const unknown = { state: 'unknown', have: 'Your account copy does not say.', builds: '', count: 0 };

  // Each system's reading: { state: unused | started | used | unknown, have (what the account shows), builds (what it
  // opens for your builds, in words), count (how many of your items it would touch: the page sorts by it) }.
  const MEASURE = {
    helminth(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.frames.length, on = F.frames.filter(x => x.helminth).length, sub = F.subsumed || 0;
      const state = on ? byShare(on, n) : sub || F.helminthBuilt ? 'started' : 'unused';
      return { state, count: n - on,
        have: (F.helminthBuilt === false ? 'No Helminth on your ship yet' : F.helminthBuilt ? 'The Helminth is built' : 'The Helminth is not shown') + '; ' + plural(sub, 'Warframe') + ' subsumed; ' + on + ' of your ' + plural(n, 'Warframe') + ' carry a Helminth ability.',
        builds: on === 0 ? 'An ability swap on any of your ' + plural(n, 'Warframe') + ': a Helminth ability, or one learned from a Warframe you subsume.'
          : (n - on) + ' of your ' + plural(n, 'Warframe') + ' could still take a Helminth ability' + (sub ? '; each Warframe subsumed adds one more to choose from.' : '.') };
    },
    shards(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.frames.length, withS = F.frames.filter(x => (x.shards || []).length).length, sock = F.frames.reduce((t, x) => t + (x.shards || []).length, 0);
      return { state: byShare(withS, n), count: n - withS,
        have: plural(sock, 'shard') + ' socketed, on ' + withS + ' of your ' + plural(n, 'Warframe') + '.',
        builds: 'Up to 5 shards on each Warframe, each a stat bonus: ' + Math.max(0, 5 * n - sock) + ' of the ' + 5 * n + ' slots on your Warframes are empty.' };
    },
    arcanes(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.frames.length, on = F.frames.filter(x => (x.builds || []).some(b => b && (b.arcanes || []).length)).length;
      return { state: byShare(on, n), count: n - on,
        have: (F.arcanesOwned == null ? '' : plural(F.arcanesOwned, 'kind') + ' of arcane owned; ') + on + ' of your ' + plural(n, 'Warframe') + ' have one fitted.',
        builds: 'Two arcanes on each Warframe: ' + (n - on) + ' of your ' + plural(n, 'Warframe') + ' have none fitted.' };
    },
    exilus(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.frames.length, on = F.frames.filter(x => has(x, 'Exilus')).length;
      return { state: byShare(on, n), count: n - on, have: on + ' of your ' + plural(n, 'Warframe') + ' have an Exilus slot.',
        builds: 'One more mod slot, for Exilus mods: ' + (n - on) + ' of your ' + plural(n, 'Warframe') + ' have none.' };
    },
    umbra(F) {
      if (!F.arsenalKnown) return unknown;
      const can = F.frames.concat(F.melee, F.secondary), on = can.filter(x => (x.polarity || []).some(p => p && p.Value === 'AP_UMBRA')).length;
      return { state: on ? 'started' : 'unused', count: can.length - on, have: on ? plural(on, 'item') + ' with an Umbra slot.' : 'No item with an Umbra slot.',
        builds: 'The Umbra polarity on a slot of any of your ' + plural(can.length, 'Warframe and melee or secondary weapon', 'Warframes and melee and secondary weapons') + '.' };
    },
    catalysts(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.weapons.length, on = F.weapons.filter(x => has(x, 'Catalyst/Reactor')).length;
      return { state: byShare(on, n), count: n - on, have: on + ' of your ' + plural(n, 'weapon') + ' have a Catalyst.',
        builds: 'Double the mod capacity: ' + (n - on) + ' of your ' + plural(n, 'weapon') + ' have none.' };
    },
    incarnon(F) {
      if (!F.arsenalKnown) return unknown;
      const on = F.weapons.filter(x => has(x, 'Incarnon') || x.incarnonRank != null).length;
      return { state: on ? (on >= 5 ? 'used' : 'started') : 'unused', count: F.weapons.length ? 1 : 0, have: on ? plural(on, 'weapon') + ' with an Incarnon form.' : 'No weapon with an Incarnon form.',
        builds: 'An Incarnon form and its evolutions on an Incarnon weapon, or on a weapon an Incarnon Genesis fits.' };
    },
    rivens(F) {
      if (F.rivens == null) return unknown;
      const n = F.rivens, v = F.veiled || 0;
      return { state: n ? 'used' : v ? 'started' : 'unused', count: F.weapons.length,
        have: plural(n, 'Riven') + (v ? ', ' + v + ' still veiled' : '') + '.',
        builds: 'A Riven is made for one weapon and its variants: extra stats on top of a build' + (F.arsenalKnown ? ', for any of your ' + plural(F.weapons.length, 'weapon') : '') + '.' };
    },
    valence(F) {
      if (!F.arsenalKnown) return unknown;
      const on = F.weapons.filter(x => x.valence).length;
      return { state: on ? (on >= 3 ? 'used' : 'started') : 'unused', count: 1, have: on ? plural(on, 'weapon') + ' with a bonus element.' : 'None owned.',
        builds: 'Weapons with a bonus element of their own, raised by fusing two of the same.' };
    },
    focus(F) {
      if (!F.focusWays) return unknown;
      const n = F.focusWays.length, u = F.focusWays.filter(w => w.universal).length;
      return { state: n === 0 ? 'unused' : u ? 'used' : 'started', count: F.arsenalKnown ? F.frames.length : 1,
        have: n ? plural(n, 'Focus way') + ' unlocked' + (u ? ', ' + u + ' made to count for every school.' : '.') : 'No Focus way unlocked.',
        builds: 'Focus abilities: some help the Operator, some the Warframe, some both.' };
    },
    amps(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.amps.length;
      return { state: n ? (n >= 2 ? 'used' : 'started') : 'unused', count: 1, have: n ? plural(n, 'Amp') + ' owned.' : 'No Amp owned.',
        builds: 'An Amp for the Operator, with two arcane slots of its own.' };
    },
    companions(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.companions.length;
      return { state: n ? (n >= 3 ? 'used' : 'started') : 'unused', count: 1, have: n ? plural(n, 'companion') + ' owned.' : 'No companion owned.', builds: 'A companion and its weapon, each with mods of its own.' };
    },
    archwing(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.archwings.length;
      return { state: n ? 'used' : 'unused', count: 1, have: n ? plural(n, 'Archwing') + ' owned.' : 'No Archwing owned.', builds: 'Archwing builds, with arch-guns and arch-melee.' };
    },
    necramech(F) {
      if (!F.arsenalKnown) return unknown;
      const n = F.mechs.length;
      return { state: n ? 'used' : 'unused', count: 1, have: n ? plural(n, 'Necramech') + ' owned.' : 'No Necramech owned.', builds: 'A Necramech of your own to mod.' };
    },
    lenses(F) {
      if (!F.arsenalKnown) return unknown;
      const on = F.all.filter(x => x.lens).length;
      return { state: on ? (on >= 5 ? 'used' : 'started') : 'unused', count: 0, have: on ? plural(on, 'item') + ' with a Focus Lens.' : 'No item with a Focus Lens.',
        builds: 'Nothing for builds: more Focus points from the affinity on fully levelled items.' };
    },
    railjack(F) { return intrinsics(F, 'Railjack', 'Nothing for Warframe or weapon builds: they work the Railjack and its crew.'); },
    drifter(F) { return intrinsics(F, 'Drifter', 'Nothing for Warframe or weapon builds: they work the Drifter in Duviri.'); }
  };
  function intrinsics(F, side, builds) {
    if (!F.intrinsics) return unknown;
    const mine = F.intrinsics.filter(i => i && new RegExp('^' + side + ' ').test(String(i.name || ''))), ranks = mine.reduce((t, i) => t + (Number(i.rank) || 0), 0);
    const full = mine.length > 0 && mine.every(i => Number(i.rank) >= 10);
    return { state: ranks === 0 ? 'unused' : full ? 'used' : 'started', count: 0,
      have: ranks ? mine.filter(i => i.rank > 0).map(i => i.name.replace(side + ' ', '') + ' ' + i.rank).join(', ') + ' (rank of 10).' : 'No rank in any class.', builds };
  }

  // The breadth view. account: as PantheonAccount.buildAccount makes it; judged (optional): PantheonUnlocks.evaluate's
  // result, for whether a system not used yet is open to you. Returns { known, systems: [{ id, name, area, state, have,
  // builds, noBuilds, count, gate: { id, name, state, missing } | null, src }], counts: { unused, started, used,
  // unknown }, firsts: the systems not used yet that change builds and are open now (or to ask about), best first }.
  function view(account, judged) {
    const F = facts(account);
    const items = judged && Array.isArray(judged.items) ? new Map(judged.items.map(i => [i.id, i])) : null;
    const counts = { unused: 0, started: 0, used: 0, unknown: 0 };
    const systems = SYSTEMS.map((s, i) => {
      const m = F.known ? MEASURE[s.id](F) : unknown;
      const it = items && s.gate ? items.get(s.gate) : null;
      const gate = it ? { id: it.id, name: it.name, state: it.state, missing: it.state === 'done' || it.state === 'open' ? '' : (global.PantheonUnlocks ? global.PantheonUnlocks.blockers(it) : '') } : null;
      counts[m.state]++;
      return { id: s.id, name: s.name, area: s.area, order: i, state: m.state, have: m.have, builds: m.builds, noBuilds: !!s.noBuilds, count: m.count || 0, gate, src: s.src };
    });
    const STATE = { unused: 0, started: 1, used: 2, unknown: 3 }, GATE = { done: 0, open: 0, ask: 1, blocked: 2 };
    const gateRank = s => (s.gate ? GATE[s.gate.state] : 0);
    systems.sort((a, b) => STATE[a.state] - STATE[b.state] || (a.noBuilds - b.noBuilds) || gateRank(a) - gateRank(b) || b.count - a.count || a.order - b.order);
    const firsts = systems.filter(s => (s.state === 'unused' || s.state === 'started') && !s.noBuilds && gateRank(s) < 2);
    return { known: F.known, systems, counts, firsts };
  }

  const api = { SYSTEMS, facts, view, READ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonBreadth = api;
})(typeof window !== 'undefined' ? window : globalThis);
