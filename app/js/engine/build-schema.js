// Pantheon engine: the one build shape (pure data and functions, no file or network access).
// What it is for: every build that reaches the page (a saved build, a loadout slot's build, an Overframe link, a share
// code, pasted text, an account config) is brought to one shape here, PantheonBuildSchema.clean, at the edge where it
// arrives. The shape and its limits are app/data/build-schema.json, which the helper checks saved builds against too
// (helper/Pantheon.Builds.psm1); polarities and Valence elements are the shared vocabulary's (engine/vocab.js).
// The data is copied in below by tools/data/Write-Vocab.ps1 (the engine test page cannot fetch); the suite fails when
// the copy and the file differ. It sends nothing and reads nothing.
// What it refuses: a build with no usable item (null); a field it does not know (dropped); a game path, polarity or
// element it does not know (that slot left empty, never guessed). Ranks and counts are brought into their range.
'use strict';

(function (global) {
  // BUILD-SCHEMA-DATA-BEGIN (written by tools/data/Write-Vocab.ps1 from app/data/build-schema.json; do not edit by hand)
  const DATA = {
    "_what": "Pantheon's one build shape: what a saved build, a loadout slot's build, an Overframe link, a share code, pasted text and an account config all become at their edge. Read by the page (app/js/engine/build-schema.js, PantheonBuildSchema.clean; a copy written by tools/data/Write-Vocab.ps1) and the helper (helper/Pantheon.Builds.psm1, through Get-PantheonBuildSchema). Mods are { id, rank } in the game's slot order (slot 1 top left first). Polarities are the shared vocabulary's codes (vocab.json polarity, pickable) or '' for none; a Valence element is a vocabulary valence code.",
    "version": 1,
    "shapes": {
      "weapon": "{ name, weapon, mods[modSlots], exilus, stance, arcane, valence { element, percent }, polarities { mods[modSlots], exilus, stance }, perks?, use?, riven? }",
      "frame": "{ name, frame, mods[modSlots], aura, exilus, arcanes[frameArcanes], polarities { mods[modSlots], aura, exilus }, helminth?, extras[extras]? }",
      "companion": "{ name, kind: companion | vehicle, item, mods[companionSlots], polarities { mods[companionSlots] } }",
      "ref": "{ id: gamePath, rank } or null"
    },
    "patterns": {
      "gamePath": "^/Lotus/[A-Za-z0-9_/]{1,200}$",
      "rivenTag": "^[A-Za-z]{1,80}$",
      "perk": "^[\\w :'.,&()-]{1,79}$",
      "helminthAbility": "^[\\w :'.,&()-]{1,60}$"
    },
    "limits": {
      "name": 60,
      "modSlots": 8,
      "companionSlots": 12,
      "carriedCompanionSlots": 10,
      "rank": [0, 30],
      "rivenRank": [0, 8],
      "rivenStats": 4,
      "rivenValue": [-1000, 1000],
      "rivenRoll": [0, 1],
      "valencePercent": [0, 60],
      "valencePercentKept": [0, 100],
      "frameArcanes": 2,
      "perks": 6,
      "shards": 5,
      "extras": 3,
      "helminthSlot": [1, 4],
      "notes": 2000
    },
    "_sources": {
      "rank": "the game's mods rank 0 to 10 (Primed and others), arcanes 0 to 5; 30 is a ceiling kept for the helper's older files",
      "valencePercent": "a Kuva, Tenet or Coda weapon's bonus element is 25% to 60% of its base damage (the WARFRAME Wiki's Valence Fusion page, read 2026-11-27) [S]; valencePercentKept: what the helper has always accepted in a saved file, then brought to valencePercent's range",
      "rivenRank": "a riven mod ranks 0 to 8 [V]",
      "slots": "8 mod slots on Warframes and weapons; companions and vehicles up to 12 (a beast's claws: 10 and a posture mod) [V]; carriedCompanionSlots: a companion a Warframe carries in a build's extras (Brysko's hound Laika), 10 (2026-12-19)"
    }
  };
  // BUILD-SCHEMA-DATA-END

  const V = global.PantheonVocab;
  const L = DATA.limits, PATH = new RegExp(DATA.patterns.gamePath), TAG = new RegExp(DATA.patterns.rivenTag);
  const PERK = new RegExp(DATA.patterns.perk), HELMINTH = new RegExp(DATA.patterns.helminthAbility);
  const clamp = (v, range) => Math.max(range[0], Math.min(range[1], v));
  const int = (v, range) => clamp(Math.floor(Number(v) || 0), range);
  const isPath = s => typeof s === 'string' && PATH.test(s);

  // A slot polarity: one the shared vocabulary lets a slot have (pickable), else '' (none).
  // (2026-12-19, tests/fixtures/polarities.js) A code in any case or with spaces round it is read (" ap_any " is AP_ANY);
  // a name ("madurai"), AP_UNIVERSAL (the game's "no polarity") and any code no slot has read as none, for that slot alone.
  const POLARITIES = (V.DATA.polarity || []).filter(e => e.pickable).map(e => e.code);
  function polarity(p) { const s = typeof p === 'string' ? p.trim().toUpperCase() : ''; return POLARITIES.indexOf(s) >= 0 ? s : ''; }
  // { id, rank } or null.
  function ref(r) { return r && typeof r === 'object' && isPath(r.id) ? { id: r.id, rank: int(r.rank, L.rank) } : null; }
  function refs(a, n) { const out = []; for (let i = 0; i < n; i++) out.push(ref(Array.isArray(a) ? a[i] : null)); return out; }
  function pols(a, n) { return Array.from({ length: n }, (_, i) => polarity((Array.isArray(a) ? a : [])[i])); }
  function name(s) { return typeof s === 'string' ? s.replace(/[<>\u0000-\u001f]/g, ' ').slice(0, L.name) : ''; }
  function valence(v) {
    const e = v && typeof v.element === 'string' ? V.entry('valence', v.element) : null;
    return e && e.code === v.element ? { element: e.code, percent: clamp(Number(v.percent) || 0, L.valencePercent) } : { element: '', percent: 0 };
  }

  // A build in the one shape, or null when it has no usable item. Which shape: a frame, a weapon, or a companion or
  // vehicle (kind), as build-schema.json's shapes say.
  function clean(b) {
    if (!b || typeof b !== 'object') return null;
    const pol = b.polarities && typeof b.polarities === 'object' ? b.polarities : {};
    const extraPols = keys => { const o = { mods: pols(pol.mods, L.modSlots) }; for (const k of keys) o[k] = polarity(pol[k]); return o; };
    if (isPath(b.frame)) {
      const f = { name: name(b.name), frame: b.frame, mods: refs(b.mods, L.modSlots), aura: ref(b.aura), exilus: ref(b.exilus), arcanes: refs(b.arcanes, L.frameArcanes), polarities: extraPols(['aura', 'exilus']) };
      // (s57) Its Helminth ability (a name and its ability slot) and its exalted weapons' mods (the Warframe bench's extras).
      if (b.helminth && typeof b.helminth.ability === 'string' && HELMINTH.test(b.helminth.ability)) f.helminth = { ability: b.helminth.ability, slot: int(b.helminth.slot || L.helminthSlot[0], L.helminthSlot) };
      if (Array.isArray(b.extras)) f.extras = b.extras.slice(0, L.extras).filter(x => x && isPath(x.item)).map(x => {
        const xp = x.polarities && typeof x.polarities === 'object' ? x.polarities : {};
        return { item: x.item, mods: refs(x.mods, L.modSlots), aura: null, exilus: ref(x.exilus), stance: ref(x.stance), arcane: ref(x.arcane),
          polarities: { mods: pols(xp.mods, L.modSlots), aura: '', exilus: polarity(xp.exilus), stance: polarity(xp.stance) } };
      });
      return f;
    }
    if (isPath(b.weapon)) {
      // (2026-12-19) A Valence bonus is one of the seven the game gives (the vocabulary's valence): Puncture or Slash reads as none.
      const w = { name: name(b.name), weapon: b.weapon, mods: refs(b.mods, L.modSlots), exilus: ref(b.exilus), stance: ref(b.stance), arcane: ref(b.arcane), valence: valence(b.valence), polarities: extraPols(['exilus', 'stance']) };
      // An Incarnon weapon's chosen evolutions (perk ids, one a tier) and whether its Incarnon form is on.
      if (Array.isArray(b.perks)) w.perks = b.perks.slice(0, L.perks).map(x => (typeof x === 'string' && PERK.test(x) ? x : null));
      if (b.use && b.use.evo === true) w.use = { evo: true, frame: null, shards: null };
      // A riven: rank, polarity and up to four stats { tag, value, curse, roll }.
      if (b.riven && typeof b.riven === 'object') w.riven = { rank: int(b.riven.rank, L.rivenRank), polarity: polarity(b.riven.polarity),
        stats: (Array.isArray(b.riven.stats) ? b.riven.stats : []).slice(0, L.rivenStats).filter(s => s && typeof s.tag === 'string' && TAG.test(s.tag) && isFinite(Number(s.value)))
          .map(s => ({ tag: s.tag, value: Number(s.value), curse: !!s.curse, roll: s.roll == null ? null : clamp(Number(s.roll), L.rivenRoll) })) };
      return w;
    }
    if ((b.kind === 'companion' || b.kind === 'vehicle') && isPath(b.item)) return { name: name(b.name), kind: b.kind, item: b.item, mods: refs(b.mods, L.companionSlots), polarities: { mods: pols(pol.mods, L.companionSlots) } };
    return null;
  }

  const api = { DATA, VERSION: DATA.version, LIMITS: L, clean, ref, polarity, POLARITIES, valence, isPath };
  global.PantheonBuildSchema = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
