// Pantheon engine: a Railjack's Plexus (session s52, the large gaps). Pure functions.
// The Plexus holds the Railjack's mods, which DE's export lists as ExportAvionics (82 on the 2026-10-28 data), filed
// by their path: Abilities (the three Battle slots), Tactical (the three Tactical slots), and Piloting, Gunnery and
// Engineering (the Integrated slots; the ones named "... Matrix" are auras). The game's layout, taken from the
// WARFRAME Wiki's Plexus page as remembered, NOT read from data: one aura, eight Integrated, three Battle, three
// Tactical. (s54) Seen so in the game, 2026-11-30: its Plexus screen counts "Integrated 9/9" with the aura among
// them, "Battle 3/3" and "Tactical 3/3". A mod's lines are DE's own words at each rank; Pantheon adds up the percent lines that read alike and
// leaves every line in words. What is NOT here: the Railjack's own parts (shields, engines, reactor houses beyond
// the reactor's ability stats, which Mimir's ability view has), its guns, and so its hull, speed and damage.
'use strict';

(function (global) {
  const LAYOUT = [{ id: 'aura', label: 'Aura', count: 1 }, { id: 'integrated', label: 'Integrated', count: 8 }, { id: 'battle', label: 'Battle', count: 3 }, { id: 'tactical', label: 'Tactical', count: 3 }];
  const plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  // Which group of slots a Plexus mod goes in: 'battle', 'tactical', 'aura' or 'integrated' ('' for something else).
  function groupOf(mod) {
    const p = String((mod && mod.uniqueName) || '');
    if (!/\/Railjack\//.test(p)) return '';
    if (/\/Railjack\/Abilities\//.test(p)) return 'battle';
    if (/\/Railjack\/Tactical\//.test(p)) return 'tactical';
    return / Matrix$/.test(String(mod.name || '')) ? 'aura' : 'integrated';
  }
  // (s57) A Battle or Tactical mod's type: Defensive, Offensive or Super. Not in DE's data: the WARFRAME Wiki's Plexus
  // Mods navbox (read 2026-12-04), which agrees with the game's Plexus screen, where the three Battle and the three
  // Tactical slots hold one of each type, in that order (Blackout Pulse, Particle Ram, Seeker Volley; Form Up, Battle
  // Stations, Void Cloak). '' for a mod not listed.
  const KIND_OF = {
    'Munitions Vortex': 'defensive', 'Blackout Pulse': 'defensive', 'Countermeasures': 'defensive',
    'Particle Ram': 'offensive', 'Tether': 'offensive', 'Shatter Burst': 'offensive',
    'Seeker Volley': 'super', 'Void Hole': 'super', 'Phoenix Blaze': 'super',
    'Breach Quanta': 'defensive', 'Form Up': 'defensive', 'Squad Renew': 'defensive', 'Intruder Stasis': 'defensive',
    'Battle Stations': 'offensive', 'Death Blossom': 'offensive',
    'Flow Burn': 'super', 'Battle Forge': 'super', 'Fire Suppression': 'super', 'Void Cloak': 'super'
  };
  const KINDS = ['defensive', 'offensive', 'super'];
  function kindOf(mod) { return (mod && KIND_OF[mod.name]) || ''; }
  // Whether a mod may sit in a slot: the right group, and in a Battle or Tactical slot, that slot's type (slot 0
  // Defensive, 1 Offensive, 2 Super). A Battle or Tactical mod of no known type fits any slot of its group.
  function slotFits(mod, gid, i) {
    if (groupOf(mod) !== gid) return false;
    if (gid !== 'battle' && gid !== 'tactical') return true;
    const k = kindOf(mod);
    return !k || KINDS[i] === k;
  }
  function maxRank(mod) { return Math.max(0, ((mod && mod.levelStats) || []).length - 1); }
  // A mod's lines at a rank, in DE's words.
  function linesAt(mod, rank) {
    const ls = (mod && mod.levelStats) || [], row = ls[Math.max(0, Math.min(ls.length - 1, Number(rank) || 0))] || {};
    return (row.stats || []).map(plain).filter(Boolean);
  }
  // A build: { aura: [slot], integrated: [...], battle: [...], tactical: [...] }, each slot { mod, rank } or null.
  // Returns { drain (every mod's base drain plus its rank; an aura's is given back as capacity: auraGives), auraGives,
  // lines: [{ group, mod, text }] (every line, in the mods' own words), totals: [{ what, percent }] (lines of the
  // shape "+N% What" added up across the Integrated and aura mods), doubles: [mod names fitted twice] }.
  function evaluate(build) {
    let drain = 0, auraGives = 0;
    const lines = [], totals = new Map(), seen = new Map(), doubles = [];
    for (const g of LAYOUT) {
      for (const s of (build && build[g.id]) || []) {
        if (!s || !s.mod) continue;
        const size = Math.abs(Number(s.mod.baseDrain) || 0) + Math.max(0, Number(s.rank) || 0), name = s.mod.name || 'A mod';
        if (g.id === 'aura') auraGives += size; else drain += size;
        seen.set(name, (seen.get(name) || 0) + 1);
        for (const text of linesAt(s.mod, s.rank)) {
          lines.push({ group: g.id, mod: name, text });
          if (g.id === 'battle' || g.id === 'tactical') continue;
          for (const part of text.split(/\s*\/\s*(?=[+-])|,\s*(?=[+-]\d)/)) {
            const m = /^([+-]\d+(?:\.\d+)?)% (.+?)\.?$/.exec(part.trim());
            if (m) totals.set(m[2], (totals.get(m[2]) || 0) + Number(m[1]));
          }
        }
      }
    }
    for (const [name, n] of seen) if (n > 1) doubles.push(name);
    return { drain, auraGives, lines, totals: [...totals].map(([what, percent]) => ({ what, percent: Math.round(percent * 100) / 100 })).sort((a, b) => a.what.localeCompare(b.what)), doubles };
  }
  // An empty build of the game's layout.
  function empty() { const out = {}; for (const g of LAYOUT) out[g.id] = new Array(g.count).fill(null); return out; }
  // (2026-12-19) The account's Plexus (PantheonAccount.railjack().plexus: [{ at, type, rank }], `at` the slot's place in
  // the game's list: Battle 0-2, Tactical 3-5, then the Integrated ones with the aura among them) as a build of this
  // layout: { <group>: [{ id, rank } | null] }. A Battle or Tactical mod keeps its slot where it fits there; a mod
  // not in `mods` (DE's ExportAvionics) is left out. null when nothing could be placed.
  function fromAccount(slots, mods) {
    const byId = new Map((mods || []).filter(m => m && m.uniqueName).map(m => [m.uniqueName, m])), b = empty();
    let placed = 0;
    for (const s of (Array.isArray(slots) ? slots : []).slice().sort((x, y) => (Number(x && x.at) || 0) - (Number(y && y.at) || 0))) {
      const m = s && byId.get(s.type), gid = groupOf(m);
      if (!m || !b[gid]) continue;
      const own = gid === 'battle' ? Number(s.at) : gid === 'tactical' ? Number(s.at) - 3 : -1;
      const at = own >= 0 && own < b[gid].length && !b[gid][own] && slotFits(m, gid, own) ? own : b[gid].findIndex((x, j) => !x && slotFits(m, gid, j));
      if (at < 0) continue;
      b[gid][at] = { id: m.uniqueName, rank: Math.max(0, Math.min(maxRank(m), Number(s.rank) || 0)) };
      placed++;
    }
    return placed ? b : null;
  }

  const api = { LAYOUT, KINDS, groupOf, kindOf, slotFits, maxRank, linesAt, evaluate, empty, fromAccount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPlexus = api;
})(typeof window !== 'undefined' ? window : globalThis);
