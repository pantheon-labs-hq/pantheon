// Pantheon engine: finding game names in text (plan 22, the owner's rule: every proper noun carries its picture).
// Pure functions, no page access. build() makes an index of every game thing that has a name and a picture source
// (Warframes, weapons, mods, arcanes, abilities, resources and other items from DE's game data; damage types;
// factions; syndicates; a few currencies); find() lists where those names stand in a piece of text. The page part
// (app/js/names.js) puts the picture beside each.
'use strict';

(function (global) {
  // Catalogue categories whose rows are named in text, best first: when two things share a name, the earlier wins.
  const CATEGORIES = ['Warframe', 'Primary', 'Secondary', 'Melee', 'Archwing', 'Necramech', 'Arch-gun', 'Arch-melee', 'Amp', 'Companion', 'Companion weapon',
    'Mod', 'Arcane', 'Resource', 'Component', 'Gear', 'Relic', 'Helminth ability', 'Railjack weapon', 'Blueprint'];
  // Damage types as Pantheon writes them. The last three are ordinary words too often ("Void fissure", "True"), so
  // they count only when the word damage, status or proc follows.
  const DAMAGE = global.PantheonDamage.BASIC;   // (normalise, 2026-12-19) engine/damage.js is the one list
  // (s57, ready for the Tau update of 2026-12-09) Bind, Marrow and Rend, the Tau combinations (engine/damage.js), are
  // ordinary words as well, so they too need the word after them. No picture of theirs ships yet.
  const DAMAGE_WITH_WORD = ['Void', 'Tau', 'True', 'Bind', 'Marrow', 'Rend'];
  // Things with no row of their own in DE's item lists. id: a game id whose picture stands for it (null: none yet).
  const EXTRA = [
    { name: 'Endo', kind: 'currency', id: '/Lotus/Upgrades/Mods/FusionBundles/CommonFusionBundle' },
    // (s52: the game's picture list has neither, so the WARFRAME Wiki's small icon stands for them: `file`.)
    { name: 'Credits', kind: 'currency', id: null, file: 'Credits64.png' },
    { name: 'Platinum', kind: 'currency', id: null, file: 'Platinum64.png' },
    { name: 'Ducats', kind: 'currency', id: '/Lotus/Types/Items/MiscItems/PrimeBucks' }
  ];
  // Game names that are also ordinary English words. They are matched inside a sentence (where the capital letter
  // marks the name) and when they stand alone, but not as the first word of a sentence ("Reach the exit").
  const PLAIN = new Set(('Adaptation Ambush Anticipation Armchair Assimilate Aviator Bellows Bile Blaze Botanist Brash Carrier Catapult Charm Cipher Circuits ' +
    'Conductor Constitution Continuity Convulsion Cordon Countermeasures Counterweight Despair Despoil Devourer Disruptor Downpour Dread Dreamers Duality Enraged ' +
    'Equilibrium Extend Failsafe Fang Ferocity Fetch Firestorm Firewall Flow Fortitude Frostbite Fury Gaze Ghost Glaive Guardian Gunslinger Harmony Hate Haymaker ' +
    'Hemorrhage Howl Hush Infection Infiltrate Insatiable Insignia Insulation Intensify Intruder Investigator Jolt Locker Looter Machete Maggot Maim Maul Medallion ' +
    'Mischief Mobilize Negate Neutralize Numb Overcharged Overextended Override Parallax Parry Pennant Physique Poise Pounce Predator Preparation Protect Provoked ' +
    'Pummel Rage Ramble Ravage Reach Reawaken Rebound Recover Recuperate Reflect Reflection Regen Regulators Rejuvenation Resonance Retribution Retrieve Revenge ' +
    'Rupture Rush Sacrifice Safeguard Salvage Sanctuary Savagery Scavenge Scorch Seeker Shade Sharpshooter Shelter Shepherd Shred Shredder Shrewd Sideboard ' +
    'Singularity Stabilizer Stalk Starburst Stinger Stitch Streamline Stretch Suppress Sweeper Swipe Talons Tether Thugs Thunderbolt Trample Transfusion Tremor ' +
    'Tribunal Twitch Unleashed Untraceable Vacuum Vaporize Vengeance Vigor Vitality Vortex Warhead Wellspring Whirlwind Wildfire Wrath Zenith ' +
    'Impact Puncture Slash Heat Cold Electricity Toxin Blast Corrosive Gas Magnetic Radiation Viral').split(' '));
  // Names never picked out of running text: each is far more often an ordinary word or one of Pantheon's own
  // (a page asking for one of these by name, through named(), still gets its picture).
  const NEVER = new Set(('Nightwave Railjack Arsenal Overview Mark Stock Temple Seed War Hunt Dig Bite Boot Bore Drip Juice Slap Zip Pride Glory Unity Scrap Omni ' +
    'Liset Standing Deimos').split(' '));
  // Whole phrases that are not a game thing with a picture but hold the name of one ("Kuva Fortress" is a place,
  // not Kuva). They are matched first and left bare, like quest names and the places of the star chart.
  const PHRASES = ['Kuva Fortress', 'Kuva Lich', 'Kuva Liches', 'Kuva Siphon', 'Kuva Flood', 'Kuva Survival', 'Kuva Larvling', 'Void Fissure', 'Void Fissures', 'Void Storm', 'Void Storms',
    'Void Relic', 'Void Relics', 'Void Cascade', 'Void Flood', 'Void Armageddon', 'Steel Path', 'Arcane Adapter', 'Orokin Vault', 'Orokin Derelict', 'Orokin Tower', 'Corpus Ship', 'Corpus Gas City',
    'Corpus Ice Planet', 'Corpus Outpost', 'Grineer Galleon', 'Grineer Forest', 'Grineer Asteroid', 'Grineer Shipyard', 'Grineer Settlement', 'Grineer Sealab', 'Infested Ship', 'Infested Salvage',
    'Cold weather', 'Heat wave', 'Kuva, Tenet', 'Kuva / Tenet', 'Kuva or Tenet', 'Kuva weapon', 'Kuva weapons', 'Kuva variant', 'Kuva variants'];
  // The star chart's planets and regions: "Titania (Uranus)" is a place on Uranus, not the Warframe.
  const PLANETS = ['Mercury', 'Venus', 'Earth', 'Lua', 'Mars', 'Phobos', 'Deimos', 'Ceres', 'Jupiter', 'Europa', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Sedna', 'Eris', 'Void',
    'Kuva Fortress', 'Zariman', 'Duviri', 'H\u00f6llvania', 'Veil', 'Earth Proxima', 'Venus Proxima', 'Saturn Proxima', 'Neptune Proxima', 'Pluto Proxima', 'Veil Proxima'];

  const isWordChar = c => /[A-Za-z0-9À-ɏ]/.test(c || '');
  function tidy(name) { return String(name == null ? '' : name).replace(/<[^>]+>\s*/g, '').trim(); }   // DE's "<ARCHWING> Odonata" tags are left out

  // sources: { catalogue: [{ id, name, category }], abilities: [{ name, id }], factions: [name], syndicates: [name] }.
  // Returns { byName: Map(name -> entry), first: Map(first word -> [entries, longest name first]), size }.
  // An entry: { name, kind ('item' | 'ability' | 'damage' | 'faction' | 'syndicate' | 'currency' | 'enemy' | 'phrase'), id,
  // category, plain, needsWord, faction (an enemy's), skip (a phrase, quest or place: matched, then left bare) }.
  function build(sources) {
    const s = sources || {}, byName = new Map(), later = [];
    const rank = c => { const i = CATEGORIES.indexOf(c); return i < 0 ? 999 : i; };
    for (const row of s.catalogue || []) {
      if (!row || !row.id) continue;
      const enemy = /^Enemy \((.+)\)$/.exec(row.category || '');
      // Enemies (the wiki's table) wear their faction's emblem; one-word enemy names ("Charger", "Seeker") are too
      // often ordinary words. Quests and star chart places of several words are matched and left bare.
      if (enemy) { if (/ /.test(tidy(row.name))) later.push({ name: tidy(row.name), kind: 'enemy', id: null, category: 'Enemy', faction: enemy[1] }); continue; }
      if (row.category === 'Quest or key' || row.category === 'Star chart node') { if (/ /.test(tidy(row.name))) later.push({ name: tidy(row.name), kind: 'phrase', id: null, category: row.category, skip: true }); continue; }
      if (rank(row.category) === 999) continue;
      const name = tidy(row.name);
      if (name.length < 2 || !/^[A-Z0-9]/.test(name) || /^\//.test(name)) continue;
      const have = byName.get(name);
      if (have && have.kind === 'item' && rank(have.category) <= rank(row.category)) continue;
      byName.set(name, { name, kind: 'item', id: row.id, category: row.category });
    }
    for (const a of s.abilities || []) {
      const name = tidy(a && a.name);
      if (name.length < 3 || byName.has(name)) continue;
      byName.set(name, { name, kind: 'ability', id: a.id || null, category: 'Ability' });
    }
    for (const f of s.factions || []) if (f && !byName.has(f)) byName.set(f, { name: f, kind: 'faction', id: null, category: 'Faction' });
    for (const n of s.syndicates || []) if (n && !byName.has(n)) byName.set(n, { name: n, kind: 'syndicate', id: null, category: 'Syndicate' });
    for (const x of EXTRA) if (!byName.has(x.name)) byName.set(x.name, { name: x.name, kind: x.kind, id: x.id, file: x.file || null, category: 'Currency' });
    for (const e of later) if (!byName.has(e.name)) byName.set(e.name, e);
    for (const p of PHRASES) byName.set(p, { name: p, kind: 'phrase', id: null, category: 'Phrase', skip: true });
    for (const d of DAMAGE) byName.set(d, { name: d, kind: 'damage', id: null, category: 'Damage type' });
    for (const d of DAMAGE_WITH_WORD) if (!byName.has(d)) byName.set(d, { name: d, kind: 'damage', id: null, category: 'Damage type', needsWord: true });
    const first = new Map();
    for (const e of byName.values()) {
      e.plain = PLAIN.has(e.name);
      e.never = NEVER.has(e.name);
      const key = e.name.split(' ')[0];
      if (!first.has(key)) first.set(key, []);
      first.get(key).push(e);
    }
    for (const list of first.values()) list.sort((a, b) => b.name.length - a.name.length);
    // (s57) The places a name in brackets may be: Pantheon's list and every system the game data names (a new planet
    // after an update is known at once).
    const places = new Set(PLANETS.concat((s.places || []).filter(x => typeof x === 'string' && x.length >= 3)));
    return { byName, first, size: byName.size, places };
  }

  // True when the name at `at` opens a sentence: the text starts there or a full stop, colon and the like comes
  // before it, AND an ordinary lower-case word follows it (so "Vitality (rank 10)" and a table cell are not sentences).
  function opensSentence(text, at, end) {
    let i = at - 1;
    while (i >= 0 && /\s/.test(text[i])) i--;
    const starts = i < 0 || /[.!?:;…]/.test(text[i]);
    if (!starts) return false;
    const after = /^\s+([a-z]+)/.exec(text.slice(end));
    return !!after && !/^(and|or|with|plus|is|are|was|has|gives|adds|rank|at|on|in|x|for|to|from)$/.test(after[1]);
  }

  // Where game names stand in the text: [{ start, end, entry }], left to right, never overlapping, the longest name
  // at each place. Case matters (names are written with their capitals) and a name must stand as whole words.
  function find(index, text) {
    const out = [], t = String(text == null ? '' : text);
    if (!index || !index.first || t.length < 2) return out;
    let i = 0;
    while (i < t.length) {
      const c = t[i];
      if (!/[A-Z0-9À-Þ]/.test(c) || isWordChar(t[i - 1])) { i++; continue; }
      let j = i;
      while (j < t.length && t[j] !== ' ' && t[j] !== '\n' && t[j] !== '\t') j++;
      // The first word as written, then with trailing punctuation taken off ("Serration," -> "Serration", "Excalibur's" -> "Excalibur").
      let hit = null, word = t.slice(i, j);
      for (let cut = word.length; cut > 0 && !hit; cut--) {
        const list = index.first.get(word.slice(0, cut));
        if (!list) continue;
        for (const e of list) {
          if (!t.startsWith(e.name, i) || isWordChar(t[i + e.name.length])) continue;
          if (e.never) continue;
          const end = i + e.name.length;
          if (e.needsWord && !/^ (damage|status|proc)/i.test(t.slice(end))) continue;
          if (e.plain && opensSentence(t, i, end)) continue;
          hit = { start: i, end, entry: e };
          break;
        }
      }
      // A one-word name with a planet in brackets after it is a place on the star chart ("Titania (Uranus)").
      if (hit && !hit.entry.skip && !/ /.test(hit.entry.name)) {
        const place = /^ \(([^)]{3,20})\)/.exec(t.slice(hit.end, hit.end + 24));
        if (place && (index.places ? index.places.has(place[1]) : PLANETS.includes(place[1]))) { i = hit.end; continue; }
      }
      if (hit) { if (!hit.entry.skip) out.push(hit); i = hit.end; } else i++;
    }
    return out;
  }

  // One name looked up exactly (named() uses it): the entry, or null.
  function lookup(index, name) { const e = index && index.byName && index.byName.get(tidy(name)); return e && !e.skip ? e : null; }

  // The text cut into plain pieces and names, in order: [{ text } | { text, entry }]. Nothing found: one plain piece.
  function split(index, text) {
    const t = String(text == null ? '' : text), hits = find(index, t), parts = [];
    let at = 0;
    for (const h of hits) {
      if (h.start > at) parts.push({ text: t.slice(at, h.start) });
      parts.push({ text: t.slice(h.start, h.end), entry: h.entry });
      at = h.end;
    }
    if (at < t.length || !parts.length) parts.push({ text: t.slice(at) });
    return parts;
  }

  // True when the text before a name is only a count of it: "33 Ã— ", "+1,200 ", "3x ", "" (nothing). A chip or a
  // reward line writes its picture, then the count, then the name: the picture is still that name's.
  function onlyCount(before) { return /^\s*(?:[+\-\u2212]?\s*\d[\d.,\u00a0 ]*\s*[x\u00d7]?)?\s*$/i.test(String(before == null ? '' : before)); }

  const api = { CATEGORIES, DAMAGE, DAMAGE_WITH_WORD, EXTRA, PLAIN, NEVER, PHRASES, PLANETS, build, find, lookup, split, tidy, onlyCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonNames = api;
})(typeof window !== 'undefined' ? window : globalThis);
