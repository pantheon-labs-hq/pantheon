// Pantheon's shared building blocks (plan 22, step 2; docs/planning/22-graphics-ui.md): the mod card, the arcane
// card, the Archon shard picture, the build grid with its capacity bar, and the sub-tab bar. Every page draws builds
// and tabs with these, so they look the same everywhere.
// PantheonBlocks holds the parts with something to work out (which card frame a mod wears, what a card shows, how a
// build grid is laid out, which tab a page opens on); the drawing helpers below it use main.js's el() and the
// pictures of pictures.js. Card frames come from the core set (app/img/core), mod and arcane art from the helper's
// picture cache (the game's own pictures, kept on this PC).
'use strict';

(function () {
  const RARITY_LOOK = { COMMON: 'bronze', UNCOMMON: 'silver', RARE: 'gold', LEGENDARY: 'legendary' };
  // Looks whose core set has a background of its own; the others borrow one (BORROWED) or carry it in the frame (Archon).
  const OWN_BACKGROUND = ['bronze', 'silver', 'gold', 'legendary', 'galvanized', 'amalgam'];
  const HEADERS = ['umbra', 'ashen', 'augur', 'boneblade', 'femur', 'gladiator', 'hawk', 'hunter', 'mecha', 'raptor', 'spider', 'strain', 'synth', 'tek', 'vigilante',
    'amar', 'boreal', 'nira'];
  // (s57) Looks drawn as one cut-out frame when open (and its top and bottom in a slot), as the Archon look is; those
  // with their kind's label in the frame (ANY, TOME, PARAZON, POTENCY) hide the card's own.
  const FULL_LOOKS = ['archon', 'antiquecommon', 'antiqueuncommon', 'antiquerare', 'tome', 'potency', 'antivirus', 'requiem'];
  const FRAME_LABEL = ['antiquecommon', 'antiqueuncommon', 'antiquerare', 'tome', 'potency', 'antivirus', 'requiem'];
  const ANTIQUE_LOOK = { COMMON: 'antiquecommon', UNCOMMON: 'antiqueuncommon', RARE: 'antiquerare' };
  const AVIONIC_LOOK = { COMMON: 'avionicbronze', UNCOMMON: 'avionicsilver', RARE: 'avionicgold', LEGENDARY: 'avionicgold' };

  // Which card a mod wears, told from DE's export (its id, name, rarity and set). Returns { look (the frame),
  // background (the look whose background picture goes behind it; null when the frame carries its own), header (the
  // crest on top, or null), sure (false when this is a fallback, not something the export says) }.
  //   Riven        id has /Randomized/                               riven frame, legendary background (the set has none)
  //   Archon       name "Archon ..." or id .../Warframe/Kahl/...     its own cut-out frame
  //   Galvanized   name "Galvanized ..." (ids end in SPMod)          galvanized
  //   Amalgam      id has /DualSource/ or name "Amalgam ..."         amalgam
  //   Peculiar     id has /Peculiars/                                peculiar frame over its rarity's background
  //   Umbral       set .../Sets/Umbra/ or /Sets/Sacrifice/, or Umbra polarity: legendary with the Umbra crest
  //   Set mods     set .../Sets/<Name>/: the rarity's frame with that set's crest (Amar, Boreal and Nira's cut from the
  //                wiki's cards, s57)
  //   (s57, each kind seen in the game's Mods screen, 2026-12-06; frames cut from the wiki's card pictures, the
  //   pixels a kind's cards share: tools are in the design notes, frames-in-game.md)
  //   Antique      id has /Antiques/ (not an arcane): white (Common), red (Uncommon) or blue (Rare) frame
  //   Tome         id has /Grimoire/: the Canticles' gold honeycomb frame
  //   Requiem      id has /Immortal/Immortal: the dark stone Parazon card (Fass, Lohk, ...)
  //   Antivirus    id has /Immortal/Antivirus: the cyan Parazon card (Anti-V, ByteRyte, ...)
  //   Potency      id has /DataSpike/Potency/: the portrait Parazon card (Immuno Shield, ...)
  //   Railjack     id has /Railjack/ or /CrewShip/: genesis-assets' Avionic frame parts in the rarity's metal
  //   Primed       name "Primed ...": legendary (the export lists Primed Chamber as Rare)
  //   the rest     by rarity: Common bronze, Uncommon silver, Rare gold, Legendary legendary
  // Not told apart (drawn by rarity): flawed (starter) mods, which look cracked in the game.
  function modLook(mod) {
    const id = String((mod && mod.uniqueName) || ''), name = String((mod && mod.name) || '');
    const rarity = RARITY_LOOK[mod && mod.rarity];
    const byRarity = rarity || 'bronze';
    const set = /\/Sets\/([A-Za-z]+)\//.exec(String((mod && mod.modSet) || '') || id);
    if (/\/Randomized\//.test(id) || (mod && mod.riven === true)) return { look: 'riven', background: 'legendary', header: null, sure: true };
    if (/^Archon /.test(name) || /\/Warframe\/Kahl\//.test(id)) return { look: 'archon', background: null, header: null, sure: true };
    if (/\/Upgrades\/Mods\/Antiques\//.test(id) || (/\/Antiques\//.test(id) && !/\/CosmeticEnhancers\//.test(id))) return { look: ANTIQUE_LOOK[mod && mod.rarity] || 'antiquecommon', background: null, header: null, sure: true };
    if (/\/Grimoire\//.test(id)) return { look: 'tome', background: null, header: null, sure: true };
    if (/\/Immortal\/Antivirus/.test(id)) return { look: 'antivirus', background: null, header: null, sure: true };
    if (/\/Immortal\/Immortal/.test(id)) return { look: 'requiem', background: null, header: null, sure: true };
    if (/\/DataSpike\/Potency\//.test(id)) return { look: 'potency', background: null, header: null, sure: true };
    if (/\/Railjack\/|\/CrewShip/.test(id)) return { look: AVIONIC_LOOK[mod && mod.rarity] || 'avionicbronze', background: byRarity, header: null, sure: !!rarity };
    if (/^Galvanized /.test(name)) return { look: 'galvanized', background: 'galvanized', header: null, sure: true };
    if (/\/DualSource\//.test(id) || /^Amalgam /.test(name)) return { look: 'amalgam', background: 'amalgam', header: null, sure: true };
    if (/\/Peculiars\//.test(id)) return { look: 'peculiar', background: byRarity, header: null, sure: true };
    if ((set && /^(Umbra|Sacrifice)$/.test(set[1])) || (mod && mod.polarity === 'AP_UMBRA')) return { look: 'legendary', background: 'legendary', header: 'umbra', sure: true };
    if (set) {
      const crest = set[1].toLowerCase();
      return { look: byRarity, background: byRarity, header: HEADERS.includes(crest) ? crest : null, sure: !!rarity };
    }
    if (/^Primed /.test(name)) return { look: 'legendary', background: 'legendary', header: null, sure: true };
    return { look: byRarity, background: byRarity, header: null, sure: !!rarity };
  }

  // A set mod's set: { id, name ("Vigilante Set"), max (pieces in the set), lines: [{ pieces, text }] (what the set
  // gives with that many pieces, DE's own words) }, or null for a mod of no set. sets: DE's ExportModSet list.
  function setBonus(mod, sets) {
    const id = mod && mod.modSet;
    const s = id && (sets || []).find(x => x && x.uniqueName === id);
    if (!s) return null;
    const named = /\/Sets\/([A-Za-z]+)\//.exec(id), word = named ? named[1].replace(/([a-z])([A-Z])/g, '$1 $2') : '';
    const stats = (Array.isArray(s.stats) ? s.stats : []).map(clean);
    const max = Math.max(Number(s.numUpgradesInSet) || 0, stats.length);
    const lines = stats.map((text, i) => ({ pieces: i + 1, text })).filter(l => l.text);
    return lines.length ? { id, name: (word === 'Sacrifice' ? 'Sacrificial' : word === 'Umbra' ? 'Umbral' : word) + ' Set', max, lines } : null;
  }

  // The highest rank a mod or arcane goes to.
  function maxRank(item) {
    if (!item) return 0;
    if (/\/Randomized\//.test(String(item.uniqueName || ''))) return 8;   // a Riven goes to 8; its type's entry says 0
    const n = Array.isArray(item.levelStats) && item.levelStats.length ? item.levelStats.length - 1 : (Number(item.fusionLimit) || 0);
    return Math.max(0, Math.min(10, n));
  }
  // DE's text as words: its colour tags (<DT_FIRE_COLOR>) taken out, and a number it fills in only in the game
  // (|ARMOUR|, |STACKS|, |PERCENT|: Health Conversion's and Phoenix Spirit's lines) shown as "?" rather than raw
  // (2026-12-19, display audit). (Bug hunt 5) A key DE names that way is a key, not an unknown number: Sirius &
  // Orion's ability read "? Sirius attacks ? Orion attacks"; its keys are said in words.
  const DE_KEYS = { LEFT_ATTACK: '[Left click]', RIGHT_ATTACK: '[Right click]', MELEE: '[Melee]', ALT_FIRE: '[Alt fire]', RELOAD: '[Reload]', USE: '[Use]', JUMP: '[Jump]', CROUCH: '[Crouch]' };
  const deText = s => String(s == null ? '' : s).replace(/<[^>]+>/g, '').replace(/\|([A-Za-z][A-Za-z0-9_]*)\|/g, (m, w) => DE_KEYS[w.toUpperCase()] || '?').replace(/\s*\r?\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const clean = deText;
  // What a mod or arcane says at a rank: DE's own lines for that rank, else its description.
  function statLines(item, rank) {
    if (!item) return [];
    const at = Array.isArray(item.levelStats) && item.levelStats.length ? item.levelStats[Math.max(0, Math.min(item.levelStats.length - 1, Number(rank) || 0))] : null;
    const lines = at && Array.isArray(at.stats) ? at.stats : [];
    // DE repeats a line that a later rank adds ("+1 Arcane Revive" inside the first line and again alone).
    const kept = lines.map(clean).filter((l, i, all) => l && !all.some((o, j) => j !== i && o.length > l.length && o.includes(l)) && all.indexOf(l) === i);
    if (kept.length) return kept;
    const d = item.description;
    return (Array.isArray(d) ? d : d ? [d] : []).map(clean).filter(Boolean);
  }

  // Everything a mod card shows. opts: { slotPolarity (the slot it sits in; leave out for a card on its own), drain
  // (a number, or { drain, fit }, when the caller has worked it out already), name, text (lines; for a Riven, whose
  // own name and stats the export does not hold), compat }.
  // Returns { look, background, header, name, lines, compat, rank, maxRank, polarity, drain: { value, text, fit } or
  // null }. fit: 'match' (half drain, shown green), 'mismatch' (a quarter more, red) or 'neutral' (PantheonCapacity.fit's words).
  function modCardModel(mod, rank, opts) {
    const o = opts || {}, L = modLook(mod), top = maxRank(mod);
    const r = Math.max(0, Math.min(top, Math.round(Number(rank) || 0)));
    const C = typeof PantheonCapacity !== 'undefined' ? PantheonCapacity : (typeof window !== 'undefined' ? window.PantheonCapacity : null);
    let drain = null;
    if (o.drain && typeof o.drain === 'object' && typeof o.drain.drain === 'number') drain = { value: o.drain.drain, fit: o.drain.fit || 'neutral' };
    else if (mod && typeof mod.baseDrain === 'number') {
      const d = C ? C.drain(mod, r, o.slotPolarity || '') : { drain: (Math.abs(mod.baseDrain) + r) * (mod.baseDrain < 0 ? -1 : 1), fit: 'neutral' };
      if (d) drain = { value: typeof o.drain === 'number' ? o.drain : d.drain, fit: d.fit };
    } else if (typeof o.drain === 'number') drain = { value: o.drain, fit: 'neutral' };
    if (drain) drain.text = drain.value < 0 ? '+' + (-drain.value) : String(drain.value);
    const lines = Array.isArray(o.text) ? o.text.map(clean).filter(Boolean) : o.text ? [clean(o.text)] : statLines(mod, r);
    return { look: L.look, background: L.background, header: L.header, headerTone: L.header && L.header !== 'umbra' ? L.look : '', name: o.name || (mod && mod.name) || '', lines,
      compat: String(o.compat != null ? o.compat : (mod && (mod.compatName || mod.type)) || '').toUpperCase(), rank: r, maxRank: top,
      polarity: (mod && mod.polarity) || '', drain };
  }

  // An arcane card: { name, lines, rank, maxRank (5, or 3 for the older four-step ones), rarity }.
  function arcaneModel(arcane, rank) {
    const top = Math.min(5, maxRank(arcane));
    const r = Math.max(0, Math.min(top, Math.round(Number(rank) || 0)));
    const P = typeof PantheonPictures !== 'undefined' ? PantheonPictures : (typeof window !== 'undefined' ? window.PantheonPictures : null);
    const rarity = String((arcane && arcane.rarity) || 'COMMON').toLowerCase();
    return { name: (arcane && arcane.name) || '', lines: statLines(arcane, r), rank: r, maxRank: top, rarity: P ? P.arcaneBack(rarity) : rarity };
  }

  // Archon shards: the colour names PantheonAccount.shards gives -> the tail of DE's id.
  const SHARD_ID = { Crimson: 'Amar', Azure: 'Boreal', Amber: 'Nira', Emerald: 'Green', Topaz: 'Orange', Violet: 'Violet' };
  // DE's list has the shard's picture under the plain id, and under the tauforged ("Mythic") id only the halo of
  // a tauforged shard (its glow, gleams and sparkles, with no shard in it): a tauforged shard is the halo over the shard.
  function shardId(colour) {
    return SHARD_ID[colour] ? '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal' + SHARD_ID[colour] : null;
  }
  function shardHaloId(colour) { const id = shardId(colour); return id ? id + 'Mythic' : null; }
  // What an Archon shard gives, with its numbers, for a plain and for a tauforged one (wiki "Archon Shard", the buff
  // table, read 2026-11-26: a tauforged shard gives half as much again). The account names a shard's buff by the tail
  // of DE's id, turned into Pantheon's own name for it (PantheonAccount.SHARD_BUFFS: all 27). A buff is told here by
  // its colour and the words in its name, so the game's own names as older saved builds hold them ("Regen", "Blast
  // Proc", "Toxin Heal", "Equilibrium", "Electric Damage") are told as well. [what the name holds, plain, tauforged].
  const SHARD_GIVES = {
    Crimson: [[/melee/i, '+25% melee critical damage', '+37.5% melee critical damage'], [/primary/i, '+25% status chance on primary weapons', '+37.5% status chance on primary weapons'],
      [/secondary/i, '+25% critical chance on secondary weapons', '+37.5% critical chance on secondary weapons'], [/strength/i, '+10% Ability Strength', '+15% Ability Strength'], [/duration/i, '+10% Ability Duration', '+15% Ability Duration']],
    Amber: [[/spawn|start|initial/i, '+30% of maximum energy filled on spawn', '+45% of maximum energy filled on spawn'], [/health/i, '+100% effectiveness of Health Orbs', '+150% effectiveness of Health Orbs'],
      [/energy/i, '+50% effectiveness of Energy Orbs', '+75% effectiveness of Energy Orbs'], [/cast/i, '+25% Casting Speed', '+37.5% Casting Speed'], [/parkour/i, '+15% Parkour Velocity', '+22.5% Parkour Velocity']],
    Azure: [[/regen/i, '+5 health a second', '+7.5 health a second'], [/health/i, '+150 health', '+225 health'], [/shield/i, '+150 shields', '+225 shields'], [/energy/i, '+50 energy', '+75 energy'], [/armou?r/i, '+150 armour', '+225 armour']],
    Emerald: [[/heal/i, '+2 health each time an enemy takes Toxin status damage (to 10 stacks an enemy)', '+3 health each time an enemy takes Toxin status damage (to 10 stacks an enemy)'],
      [/stack/i, '+2 to the most stacks of Corrosive status on an enemy', '+3 to the most stacks of Corrosive status on an enemy'],
      [/abilit|corros/i, '+10% ability damage on enemies with Corrosive status', '+15% ability damage on enemies with Corrosive status'],
      [/toxin|status/i, 'Toxin status effects deal +30% more damage', 'Toxin status effects deal +45% more damage']],
    Topaz: [[/secondary|crit/i, '+1% secondary critical chance per kill of an enemy with Heat status, to +50%', '+1.5% secondary critical chance per kill of an enemy with Heat status, to +75%'],
      [/shield|blast proc/i, '+5 shields per kill with Blast damage', '+7.5 shields per kill with Blast damage'], [/health|hp ?boost/i, '+1 max health per kill with Blast damage, to +300', '+2 max health per kill with Blast damage, to +450'],
      [/abilit|radiat/i, '+10% ability damage on enemies with Radiation status', '+15% ability damage on enemies with Radiation status']],
    Violet: [[/abilit|electric damage boost/i, '+10% ability damage on enemies with Electricity status', '+15% ability damage on enemies with Electricity status'],
      [/melee|crit/i, '+25% melee critical damage, doubled above 500 max energy', '+37.5% melee critical damage, doubled above 500 max energy'],
      [/pickup|orb|health|equilibrium/i, 'Health pickups give +20% energy; energy pickups give +20% health', 'Health pickups give +30% energy; energy pickups give +30% health'],
      [/primary|electric/i, '+30% Electricity damage on primary weapons, and +10% more per Crimson, Azure or Violet shard fitted', '+45% Electricity damage on primary weapons, and +15% more per Crimson, Azure or Violet shard fitted']]
  };
  // { words (what it gives, with its numbers; the buff's own name when it is not known), known }.
  function shardGives(shard) {
    const s = shard || {}, stat = String(s.stat || '');
    const hit = stat ? (SHARD_GIVES[s.colour] || []).find(r => r[0].test(stat)) : null;
    return hit ? { words: hit[s.tauforged ? 2 : 1], known: true } : { words: stat, known: false };
  }
  function shardName(shard) { return shard && SHARD_ID[shard.colour] ? (shard.tauforged ? 'Tauforged ' : '') + shard.colour + ' Archon Shard' : 'Archon Shard'; }

  // Faction and syndicate emblems (plan 22 step 3). DE's picture list has them as the glyphs players can wear, so each
  // has a game id the picture cache can ask for. Factions the list has no emblem for (Narmer, Sentient, Anarchs,
  // Duviri, wildlife...) get none.
  const GLYPH = '/Lotus/Types/StoreItems/AvatarImages/';
  const FACTION_EMBLEM = ['Grineer', 'Corpus', 'Infested', 'Orokin', 'Kuva', 'Amalgam', 'Deimos', 'Murmur', 'Scaldra', 'Techrot'];
  // A faction's name as the wiki or the game writes it -> the emblem it wears. More specific names first.
  const FACTION_ALIAS = [[/amalgam/i, 'Amalgam'], [/kuva/i, 'Kuva'], [/deimos/i, 'Deimos'], [/murmur/i, 'Murmur'], [/scaldra/i, 'Scaldra'], [/techrot/i, 'Techrot'],
    [/grineer/i, 'Grineer'], [/corpus/i, 'Corpus'], [/infest/i, 'Infested'], [/orokin|corrupted/i, 'Orokin']];
  function factionEmblem(name) {
    const hit = FACTION_ALIAS.find(([re]) => re.test(String(name || '')));
    return hit ? hit[1] : null;
  }
  function factionEmblemId(name) { const f = factionEmblem(name); return f ? GLYPH + 'Factions/GlyphFaction' + f : null; }
  // A syndicate's own emblem (the owner, 2026-11-27: "actual syndicate icons, not the representatives' pictures").
  // The six relay syndicates wear their sigil, which is the emblem itself (DE's picture list: the first sigil of
  // each, Icons/Syndicates/FactionSigil...); the glyphs used before show each syndicate's leader. Cephalon Simaris
  // has no sigil in the list and keeps his glyph.
  const SIGIL = '/Lotus/Upgrades/Skins/Sigils/SyndicateSigil';
  const SYNDICATE_EMBLEM = { 'Steel Meridian': SIGIL + 'SteelMeridianA', 'Arbiters of Hexis': SIGIL + 'ArbitersOfHexisA', 'Cephalon Suda': SIGIL + 'CephalonSudaA', 'The Perrin Sequence': SIGIL + 'PerrinSequenceA',
    'Red Veil': SIGIL + 'RedVeilA', 'New Loka': SIGIL + 'NewLokaA', 'Cephalon Simaris': GLYPH + 'ImageCephalonSimaris' };
  function syndicateEmblemId(name) {
    const n = String(name || '').replace(/^The /i, '').toLowerCase();
    const key = Object.keys(SYNDICATE_EMBLEM).find(k => k.replace(/^The /i, '').toLowerCase() === n);
    return key ? SYNDICATE_EMBLEM[key] : null;
  }
  const SYNDICATE_NAMES = Object.keys(SYNDICATE_EMBLEM);   // the syndicates with an emblem (app/js/names.js names them in text)

  // The build grid's rows, as the game's upgrade screen lays them out. kind: 'warframe' (aura and Exilus on top),
  // 'melee' (stance and Exilus), 'gun' (no top row; the Exilus slot beside the mods), or 'plain' (no top row:
  // companions and the like). counts: { mods (8), arcanes, shards, auras, stance }.
  // Returns [{ row, keys }]: 'top', 'mods1', 'mods2', 'arcanes', 'side' (a gun's Exilus), 'shards'.
  function gridPlan(kind, counts) {
    const c = counts || {}, mods = Math.max(0, Math.min(12, c.mods == null ? 8 : c.mods)), half = Math.ceil(mods / 2);
    const rows = [];
    // counts.auras: 2 for a Warframe with two aura slots (Jade): the second is 'aurab'.
    // A gun has no top row: its Exilus slot is on the right of the mods, under the arcane ('side'). counts.stance:
    // false for a melee weapon with no stance slot (an exalted one).
    // counts.exilus: false for gear with no Exilus slot (an Arch-gun or Arch-melee, s57).
    const noEx = c.exilus === false;
    const top = (kind === 'warframe' ? (c.auras === 2 ? ['aura', 'aurab', 'exilus'] : ['aura', 'exilus']) : kind === 'melee' ? (c.stance === false ? ['exilus'] : ['stance', 'exilus']) : []).filter(k => !(noEx && k === 'exilus'));
    if (top.length) rows.push({ row: 'top', keys: top });
    rows.push({ row: 'mods1', keys: Array.from({ length: half }, (_, i) => 'mod' + i) });
    if (mods > half) rows.push({ row: 'mods2', keys: Array.from({ length: mods - half }, (_, i) => 'mod' + (half + i)) });
    const arc = Math.max(0, Math.min(4, c.arcanes == null ? (kind === 'warframe' ? 2 : kind === 'plain' ? 0 : 1) : c.arcanes));
    if (arc) rows.push({ row: 'arcanes', keys: Array.from({ length: arc }, (_, i) => 'arcane' + i) });
    if (kind === 'gun' && !noEx) rows.push({ row: 'side', keys: ['exilus'] });
    const sh = Math.max(0, Math.min(5, c.shards || 0));
    if (sh) rows.push({ row: 'shards', keys: Array.from({ length: sh }, (_, i) => 'shard' + i) });
    return rows;
  }
  const SLOT_NAME = { aura: 'Aura', aurab: 'Second aura', stance: 'Stance', exilus: 'Exilus' };
  function slotLabel(key) {
    if (SLOT_NAME[key]) return SLOT_NAME[key];
    const m = /^(mod|arcane|shard)(\d+)$/.exec(key);
    return m ? (m[1] === 'mod' ? 'Slot ' : m[1] === 'arcane' ? 'Arcane ' : 'Shard ') + (Number(m[2]) + 1) : key;
  }

  // A planner's build as the build grid takes it (plan 22 step 4). The planners keep a build as { mods: [{ mod, rank }
  // or null], exilus, aura, arcane or arcanes: [{ mod, rank }], shards } and work out which slot polarity each mod
  // gets (PantheonCapacity.fitBuild: one polarity per mod that is there, in order). fit: { mods, exilus, aura }.
  // Returns { mods (8 or more slots, empty ones null), exilus, aura, arcanes: [{ arcane, rank } or null], shards }.
  // A mod with no game id is a Riven the planner kept: it wears the Riven card.
  function gridFromBuild(build, fit, arcaneSlots) {
    const b = build || {}, f = fit || {};
    const slot = (s, pol) => {
      if (!s || !s.mod) return pol ? { polarity: pol } : null;
      const riven = !s.mod.uniqueName;
      return { mod: riven ? Object.assign({}, s.mod, { riven: true }) : s.mod, rank: s.rank, polarity: pol || '', name: riven ? (s.mod.name || 'Riven') : undefined };
    };
    let k = 0;
    const mods = (b.mods || []).map(s => (s && s.mod ? slot(s, (f.mods || [])[k++]) : null));
    while (mods.length < 8) mods.push(null);
    const arc = (b.arcanes || (b.arcane ? [b.arcane] : [])).map(a => (a && a.mod ? { arcane: a.mod, rank: a.rank } : null));
    while (arc.length < (arcaneSlots || 0)) arc.push(null);
    return { mods, exilus: slot(b.exilus, f.exilus), aura: slot(b.aura, f.aura), arcanes: arc, shards: (b.shards || []).filter(Boolean) };
  }

  // The capacity bar: { text ("left/total", as the game writes it), share (0-1 of the bar filled), over (by how much) }.
  function capacityModel(cap) {
    const total = Math.max(0, Number(cap && cap.total) || 0), used = Math.max(0, Number(cap && cap.used) || 0);
    const left = cap && typeof cap.remaining === 'number' ? cap.remaining : total - used;
    return { text: left + '/' + total, share: total ? Math.max(0, Math.min(1, used / total)) : (used ? 1 : 0), over: left < 0 ? -left : 0, used, total };
  }

  // Sub-tabs: the tab a page opens on is the one asked for, else the one remembered, else the first.
  function pickTab(ids, remembered, wanted) {
    const list = Array.isArray(ids) ? ids : [];
    return list.includes(wanted) ? wanted : list.includes(remembered) ? remembered : (list[0] || null);
  }
  const TAB_KEY = 'pantheon.subtabs';
  function storageOf(store) { try { return store || (typeof localStorage !== 'undefined' ? localStorage : null); } catch (e) { return null; } }
  // The last tab of each page, kept in this browser like the look settings (one small record for all pages).
  function rememberedTabs(store) {
    try { const v = JSON.parse(storageOf(store).getItem(TAB_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
  }
  function rememberedTab(page, store) { const v = rememberedTabs(store)[page]; return typeof v === 'string' ? v : null; }
  function rememberTab(page, tab, store) {
    if (typeof page !== 'string' || !page || typeof tab !== 'string') return false;
    try { const all = rememberedTabs(store); all[page] = tab; storageOf(store).setItem(TAB_KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
  }
  // Which tab an arrow key moves to (Left / Right wrap round, Home / End jump).
  function tabByKey(ids, current, key) {
    const i = ids.indexOf(current), n = ids.length;
    if (i < 0 || !n) return null;
    return key === 'ArrowRight' ? ids[(i + 1) % n] : key === 'ArrowLeft' ? ids[(i - 1 + n) % n] : key === 'Home' ? ids[0] : key === 'End' ? ids[n - 1] : null;
  }

  // Drag and drop on a build (redesign, s57): what dropping `what` on slot `to` does, the same on every bench.
  //   what: { slot: key } (another slot's card) or { item: id } (from a tray); { remove: key } takes a slot's thing off.
  //   o: { keys (every slot key that takes part), get(key) -> { id, ... } or null, set(key, value), fits(key, slotValue)
  //        -> whether that thing may sit in that slot (an Exilus slot only Exilus mods, an aura slot only auras...),
  //        make(id) -> the slot value for a thing from the tray ({ id, rank }), or null when it is unknown }.
  // Two slots swap what they hold, when each fits where it goes. A thing from the tray goes in, and comes off any other
  // slot that held it (a build fits a thing once). Returns whether anything changed.
  function dropIntoSlots(to, what, o) {
    if (!what || !o) return false;
    if (what.remove != null) { if (!o.keys.includes(what.remove) || !o.get(what.remove)) return false; o.set(what.remove, null); return true; }
    if (!o.keys.includes(to)) return false;
    if (what.slot != null) {
      if (what.slot === to || !o.keys.includes(what.slot)) return false;
      const a = o.get(what.slot), b = o.get(to);
      if (!a || !o.fits(to, a) || (b && !o.fits(what.slot, b))) return false;
      o.set(to, a); o.set(what.slot, b || null);
      return true;
    }
    if (what.item != null) {
      const v = o.make(what.item);
      if (!v || !o.fits(to, v)) return false;
      for (const k of o.keys) { const s = o.get(k); if (k !== to && s && s.id === v.id && !s.riven) o.set(k, null); }
      o.set(to, v);
      return true;
    }
    return false;
  }

  const api = { RARITY_LOOK, OWN_BACKGROUND, HEADERS, FULL_LOOKS, FRAME_LABEL, SHARD_ID, SHARD_GIVES, shardGives, TAB_KEY, modLook, maxRank, deText, statLines, modCardModel, setBonus, arcaneModel, shardId, shardHaloId, shardName, FACTION_EMBLEM, factionEmblem, factionEmblemId, syndicateEmblemId, SYNDICATE_NAMES,
    gridPlan, slotLabel, gridFromBuild, capacityModel, pickTab, rememberedTab, rememberTab, tabByKey, dropIntoSlots };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonBlocks = api;
})();

// ---- Drawing -------------------------------------------------------------------------------------------------------

// The card frames, crests, rank stars and arcane devices of the core set, asked for once when the app starts. The
// helper answers one request at a time and fetches a game picture it does not have yet from DE while it does, so a
// frame first wanted while a list of mod art is being fetched waited behind all of it: a Riven's card stood with no
// frame, sometimes for a long while (the owner, 2026-11-26). Asked for up front, they are there before any card is.
const warmCoreCards = (() => {
  let kept = null;
  return () => {
    if (kept || typeof Image === 'undefined') return kept ? kept.length : 0;
    const P = PantheonPictures, urls = [];
    for (const [look, parts] of Object.entries(P.MOD_LOOKS)) for (const part of parts) urls.push(P.modPartUrl(look, part));
    for (const h of P.MOD_HEADERS) urls.push(P.modHeaderUrl(h));
    for (const r of P.ARCANE_BACKS) urls.push(P.arcaneBackUrl(r));
    urls.push(P.starUrl(true), P.starUrl(false), P.arcaneRankUrl(true), P.arcaneRankUrl(false));
    kept = urls.filter(Boolean).map(src => { const i = new Image(); i.decoding = 'async'; i.src = src; return i; });
    return kept.length;
  };
})();

// (Index plan step 6, 2026-12-19) A game thing as the one codex card every index draws (Muninn's arsenal, Lugh's
// "what's left", Mimir's search, Mitra): its picture, name, kind, state chips, one key fact for the page, and a click
// (or Enter) that opens its item page in Mimir. Buttons on the card (Set as a goal) keep their own click.
// o: { id (game id), name, picture (game id of the picture, else id), kind (words), custom (the player's own name for
// it), states (ids of PantheonStates, or { id: value }: levelling { rank, max }, mrLocked 12), fact (text or a node:
// the one thing this page is about), marks ([nodes], small marks such as Forma), actions ([nodes]), tip (hover text),
// open (what a click does; default openItemPage), size ('m'), pressed (true for the one picked) }.
// (2026-12-19, resilience) Any o is drawn: no name, or a raw game path for one, reads "Unknown item" (the raw id
// kept in the hover text); a fact that is not text or a node, marks or actions that are not lists, are left out.
function codexCard(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const S = typeof PantheonStates !== 'undefined' ? PantheonStates : null;
  const given = Array.isArray(o.states) ? Object.fromEntries(o.states.filter(s => typeof s === 'string').map(s => [s, true])) : (o.states && typeof o.states === 'object' ? o.states : {});
  const ids = S ? S.ordered(Object.keys(given).filter(k => given[k] != null && given[k] !== false)).filter(id => S.info(id)) : [];
  const shown = typeof PantheonCodex !== 'undefined' ? PantheonCodex.display(o.id, o.name) : { name: String(o.name || '').replace(/<[^>]+>\s*/g, '') || 'Unknown item', known: !!o.name, raw: String(o.id || '') };
  const name = shown.name;
  const nodeOrText = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : v && typeof v === 'object' && typeof v.nodeType === 'number' ? v : null);
  const listOf = v => (Array.isArray(v) ? v.map(nodeOrText).filter(Boolean) : []);
  const fact = nodeOrText(o.fact), marks = listOf(o.marks), actions = listOf(o.actions);
  const open = typeof o.open === 'function' ? o.open : (() => { if (typeof openItemPage === 'function') openItemPage(o.id, name); });
  const chips = ids.map(id => el('span', { class: 'cx-chip cx-' + id + ' cx-tone-' + ((S.info(id) || {}).tone || 'dim') }, S.chipText(id, given[id])));
  const unowned = given.notOwned && !given.owned;
  const card = el('div', { class: 'ars-tile codex-card' + (unowned ? ' ars-new' : ''), role: 'listitem', tabindex: '0', 'data-item': String(o.id || ''),
    'aria-label': name + (o.kind ? ', ' + o.kind : '') + (chips.length ? ', ' + chips.map(c => c.textContent).join(', ') : ''),
    'aria-description': (typeof o.tip === 'string' && o.tip) || (!shown.known && shown.raw) || null, 'aria-current': o.pressed ? 'true' : null, title: 'Open ' + name + ' in Mímir' },
    typeof itemPicture === 'function' ? itemPicture(o.picture || o.id || '', o.size || 'm', '') : null,
    el('div', { class: 'ars-name' }, name),
    typeof o.custom === 'string' && o.custom ? el('div', { class: 'ars-custom dim' }, '\u201c' + o.custom + '\u201d') : null,
    typeof o.kind === 'string' && o.kind ? el('div', { class: 'cx-kind dim' }, o.kind) : null,
    chips.length ? el('div', { class: 'cx-chips' }, ...chips) : null,
    fact != null && fact !== '' ? el('div', { class: 'ars-meta cx-fact' }, fact) : null,
    marks.length ? el('div', { class: 'ars-marks' }, ...marks) : null,
    actions.length ? el('div', { class: 'cx-actions' }, ...actions) : null);
  // A click on the card opens the page; one on a button, link or field inside it is that control's own.
  card.addEventListener('click', e => { const t = e.target && e.target.closest ? e.target.closest('button, a, input, select, label') : null; if (t && card.contains(t)) return; open(); });
  card.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); open(); } });
  return card;
}

// (2026-12-19, resilience) One panel's state when it has no content to show yet, or none at all: loading ("Reading
// the drop tables..."), empty ("No saved builds use it."), stale (shown, but from older data: says how old) or error
// (could not be read: what, a Try again button when retry is given, the details in the hover text). The words are the
// page's; this only draws them the same way everywhere. o: { state, text, detail, retry, retryLabel }.
function panelState(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const state = ['loading', 'empty', 'stale', 'error'].indexOf(o.state) >= 0 ? o.state : 'error';
  const text = typeof o.text === 'string' && o.text ? o.text : state === 'loading' ? 'Reading\u2026' : state === 'empty' ? 'Nothing to show.' : state === 'stale' ? 'This may be out of date.' : 'Couldn\u2019t show this.';
  const detail = o.detail == null ? '' : String((o.detail && o.detail.message) || o.detail);
  const box = el('div', { class: 'panel-state panel-' + state, role: 'status', 'data-panel-state': state, title: detail ? 'Details: ' + detail : null },
    el('p', { class: state === 'error' ? 'bad' : 'dim' }, text));
  if (typeof o.retry === 'function') box.append(el('button', { type: 'button', class: 'btn btn-secondary btn-small', onclick: () => { try { o.retry(); } catch (e) { /* the panel stays as it is */ } } }, o.retryLabel || 'Try again'));
  return box;
}

// Rank pips as on a card: one per rank the thing has, lit up to its rank.
function cardPips(rank, max, extra) {
  const box = el('span', { class: 'mc-pips' + (extra ? ' ' + extra : ''), role: 'img', 'aria-label': 'rank ' + rank + ' of ' + max });
  for (let i = 0; i < max; i++) box.append(el('i', { class: i < rank ? 'on' : '' }));
  return box;
}

// A mod as the game draws it. mod: its entry in DE's export; rank; opts: { slotPolarity, drain, compact, width (px;
// 220 open, 150 compact), name, text, compat (see PantheonBlocks.modCardModel) }.
// Open form: frame, art, drain and polarity, name, what it does, what it fits, rank pips.
// Compact form (compact: true), for a slot in a build grid: frame, art, drain and polarity, name, rank pips.
function modCard(mod, rank, opts) {
  const o = opts || {}, B = PantheonBlocks, P = PantheonPictures, m = B.modCardModel(mod, rank, o);
  const compact = !!o.compact, width = Number(o.width) || (compact ? 150 : 220);
  // A frame part that did not load (the helper was busy or just starting) is asked for once more, a little later.
  const part = (look, name, cls) => {
    const src = P.modPartUrl(look, name);
    if (!src) return null;
    const img = el('img', { class: cls, src, alt: '', draggable: 'false' });
    img.addEventListener('error', () => setTimeout(() => { img.src = src + '?again'; }, 1500), { once: true });
    return img;
  };
  const inner = el('div', { class: 'mc-in' });
  // (A look can lack a part: the native append would write the word "null" for it.)
  const put = (...nodes) => inner.append(...nodes.filter(Boolean));
  const archon = m.look === 'archon';
  // (s57) A look drawn as one cut-out frame (Archon, Antique, Tome and the Parazon kinds): no side lights, drain backer
  // or kind tab of its own; the label is in the frame (but Archon's).
  const full = B.FULL_LOOKS.includes(m.look), framed = B.FRAME_LABEL.includes(m.look);
  // The drain tab and the "fits" tab: the look's own, else its rarity's (Galvanized, Amalgam and Peculiar have none).
  const trim = P.modPartUrl(m.look, 'lowertab') ? m.look : (B.RARITY_LOOK[mod && mod.rarity] || 'bronze');
  // Behind everything: the background, then the mod's own art.
  if (m.background) inner.append(el('div', { class: 'mc-bg mc-bg-' + m.background }, part(m.background, 'background', 'mc-bgimg')));
  if (full && (compact || !archon)) inner.append(el('div', { class: 'mc-bg mc-bg-full' }, part(m.look, 'background', 'mc-bgimg')));
  const artSrc = P.pictureUrl(mod && mod.uniqueName);
  if (artSrc) {
    const art = el('img', { class: 'mc-artimg', src: artSrc, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
    art.addEventListener('error', () => art.remove(), { once: true });
    inner.append(el('div', { class: 'mc-art' }, art));
  }
  // The frame.
  if (full && !compact) put(part(m.look, 'frame', 'mc-frame'));
  else put(part(m.look, 'frametop', 'mc-top'), part(m.look, 'framebottom', 'mc-bottom'));
  if (!full) put(part(m.look, 'sidelight', 'mc-side mc-side-l'), part(m.look, 'sidelight', 'mc-side mc-side-r'));
  // A set's crest wears the colour of the card's frame (bronze, silver, gold, the white of a legendary one).
  if (m.header) put(el('img', { class: 'mc-header mc-crest-' + m.header + (m.headerTone ? ' mc-header-' + m.headerTone : ''), src: P.modHeaderUrl(m.header), alt: '', draggable: 'false' }));
  // Drain and the mod's own polarity, top right, coloured by how it fits its slot.
  if (m.drain || m.polarity) {
    const how = !m.drain ? '' : m.drain.fit === 'match' ? 'matches the slot: half drain' : m.drain.fit === 'mismatch' ? 'another polarity than the slot: a quarter more drain' : '';
    inner.append(el('div', { class: 'mc-drain mc-fit-' + (m.drain ? m.drain.fit : 'neutral'), title: m.drain ? (m.drain.value < 0 ? 'Adds ' + (-m.drain.value) + ' capacity' : 'Drain ' + m.drain.value) + (how ? ' (' + how + ')' : '') : '' },
      full ? null : part(trim, 'toprightbacker', 'mc-backer'),
      el('span', { class: 'mc-drain-in' }, m.drain ? el('b', {}, m.drain.text) : null, polaritySymbol(m.polarity))));
  }
  const text = el('div', { class: 'mc-words' }, el('div', { class: 'mc-name' }, m.name));
  let scrollText = null;
  if (!compact) {
    // Every line of the mod is there at a size that reads well; a text longer than its room scrolls by itself,
    // slowly, while the card is pointed at (scrollText: start / stop, for a card shown by pointing at something else).
    const body = el('div', { class: 'mc-text' }, ...m.lines.map(l => el('div', {}, l)));
    text.append(body);
    let timer = null;
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } body.scrollTop = 0; };
    const start = () => {
      if (timer) return;
      // (a11y pass) With motion turned down the text does not crawl: it turns a page at a time, every 3 seconds.
      if (typeof motionStill === 'function' && motionStill()) {
        timer = setInterval(() => {
          if (!body.isConnected) { stop(); return; }
          const max = body.scrollHeight - body.clientHeight;
          if (max <= 1) return;
          body.scrollTop = body.scrollTop >= max ? 0 : Math.min(max, body.scrollTop + body.clientHeight);
        }, 3000);
        return;
      }
      let pos = 0, hold = 24;   // 50 ms steps: wait 1.2 s, go down 12 px a second, wait 2 s at the end, start again
      timer = setInterval(() => {
        if (!body.isConnected) { stop(); return; }
        const max = body.scrollHeight - body.clientHeight;
        if (max <= 1) return;
        if (hold > 0) { hold--; if (!hold && pos >= max) { pos = 0; body.scrollTop = 0; hold = 24; } return; }
        pos = Math.min(max, pos + 0.6); body.scrollTop = pos;
        if (pos >= max) hold = 40;
      }, 50);
    };
    scrollText = { start, stop };
    if (m.compat && !framed) inner.append(el('div', { class: 'mc-compat' }, full ? null : part(trim, 'lowertab', 'mc-tab'), el('span', {}, m.compat)));
  }
  inner.append(text);
  if (m.maxRank > 0) inner.append(cardPips(m.rank, m.maxRank, archon ? 'mc-pips-archon' : ''));
  // (a11y pass) how it fits its slot is said too: on the card it is the drain's colour only
  const fitSaid = m.drain && m.drain.fit === 'match' ? ', polarity matches the slot' : m.drain && m.drain.fit === 'mismatch' ? ', polarity does not match the slot' : '';
  const label = m.name + (m.maxRank ? ', rank ' + m.rank + ' of ' + m.maxRank : '') + (m.drain ? ', ' + (m.drain.value < 0 ? 'adds ' + (-m.drain.value) + ' capacity' : 'drain ' + m.drain.value) + fitSaid : '');
  const card = el('div', { class: 'modcard ' + (compact ? 'mc-compact' : 'mc-open') + ' mc-look-' + m.look + (full ? ' mc-full' : '') + (m.header ? ' mc-has-header' : ''), role: 'img', 'aria-label': label, style: '--mc-s:' + (width / 256).toFixed(4) }, inner);
  // (2026-12-19) no title on a compact card: every one that is pointed at grows into its open card (cardFloat)
  if (scrollText) { card.scrollText = scrollText; card.addEventListener('mouseenter', scrollText.start); card.addEventListener('mouseleave', scrollText.stop); }
  return card;
}

// DE's list of mod sets, for a set mod's bonuses: the page's own list, else the loaded game data's.
function modSetList(sets) {
  if (Array.isArray(sets)) return sets;
  try { return (typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportUpgrades && gameFiles.ExportUpgrades.ExportModSet) || []; } catch (e) { return []; }
}
// What a set mod's set gives, as a panel for under its open card: the set's name and one line per number of pieces,
// the line for `pieces` (how many the build has) marked. Null for a mod of no set.
function setBonusPanel(mod, pieces, sets) {
  const info = PantheonBlocks.setBonus(mod, modSetList(sets));
  if (!info) return null;
  const have = Math.max(0, Math.min(info.max, Number(pieces) || 0));
  return el('div', { class: 'mc-setinfo' }, el('div', { class: 'mc-setinfo-name' }, info.name, el('span', { class: 'mc-setinfo-count' }, have + ' / ' + info.max)),
    ...info.lines.map(l => el('div', { class: 'mc-setinfo-line' + (l.pieces === have ? ' mc-setinfo-on' : '') }, el('b', {}, String(l.pieces)), el('span', {}, l.text))));
}

// An arcane as the game draws it: its own symbol (DE's picture) on the device of its rarity (bronze, silver, gold or
// the white legendary one; core set), then its rank marks and name.
// width: px of the device (150; 92 compact).
function arcanePicture(arcane, width) {
  const P = PantheonPictures, a = PantheonBlocks.arcaneModel(arcane, 0), w = Number(width) || 150;
  // (s57, the owner: "the antique arcanes ... their unique arcane icon frames") A Tektolyst Artifact's arcane (the
  // Zid-An five, /CosmeticEnhancers/Antiques/) sits on a device of its own in the game: the wiki's picture of each is
  // that device with its symbol, shipped whole (app/img/core/arcane-antique-<id>.png).
  const antique = /\/CosmeticEnhancers\/Antiques\/([A-Za-z]+)$/.exec(String((arcane && arcane.uniqueName) || ''));
  if (antique && P.ANTIQUE_ARCANES && P.ANTIQUE_ARCANES.includes(antique[1])) {
    return el('span', { class: 'arcane-pic arcane-pic-antique', style: '--arc-w:' + w + 'px' },
      el('img', { class: 'arcane-back', src: pictureStamp(P.CORE + 'arcane-antique-' + antique[1] + '.png'), alt: '', draggable: 'false' }));
  }
  const box = el('span', { class: 'arcane-pic', style: '--arc-w:' + w + 'px' }, el('img', { class: 'arcane-back', src: P.arcaneBackUrl(a.rarity), alt: '', draggable: 'false' }));
  const src = P.pictureUrl(arcane && arcane.uniqueName);
  if (src) {
    const sym = el('img', { class: 'arcane-sym', src, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
    sym.addEventListener('error', () => sym.remove(), { once: true });
    box.append(sym);
  }
  return box;
}
// Arcane rank marks: one per rank it has, filled up to its rank.
function arcaneRanks(rank, max) {
  const box = el('span', { class: 'arcane-ranks', role: 'img', 'aria-label': 'rank ' + rank + ' of ' + max });
  for (let i = 0; i < max; i++) box.append(el('i', { class: i < rank ? 'on' : '' }));
  return box;
}
// An arcane card. opts: { compact (picture, rank marks and name only), width (px of the picture) }.
function arcaneCard(arcane, rank, opts) {
  const o = opts || {}, a = PantheonBlocks.arcaneModel(arcane, rank);
  const card = el('div', { class: 'arcane-card arcane-' + a.rarity + (o.compact ? ' arcane-compact' : ''), role: 'img', 'aria-label': a.name + ', rank ' + a.rank + ' of ' + a.maxRank },
    arcanePicture(arcane, o.width || (o.compact ? 92 : 150)),
    arcaneRanks(a.rank, a.maxRank),
    el('div', { class: 'arcane-name' }, a.name));
  if (!o.compact) card.append(el('div', { class: 'arcane-text' }, ...a.lines.map(l => el('div', {}, l))));
  else if (a.lines.length) card.setAttribute('aria-description', a.lines.join(' '));
  return card;
}

// An Archon shard: DE's picture of that colour; a tauforged one has the game's own halo picture (glow, gleams and sparkles) laid over it.
// shard: { colour: 'Crimson' | 'Azure' | 'Amber' | 'Emerald' | 'Topaz' | 'Violet', tauforged, stat }.
function shardPicture(shard, size) {
  const B = PantheonBlocks, name = B.shardName(shard), id = shard ? B.shardId(shard.colour) : null;
  const box = el('span', { class: 'shard shard-' + String((shard && shard.colour) || 'none').toLowerCase() + (shard && shard.tauforged ? ' shard-tau' : ''), title: name + (shard && shard.stat ? ': ' + shard.stat : '') },
    itemPicture(id, size || 'm', name));
  if (shard && shard.tauforged && id) {
    const halo = el('img', { class: 'shard-halo', src: PantheonPictures.pictureUrl(B.shardHaloId(shard.colour)), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
    halo.addEventListener('error', () => halo.remove(), { once: true });
    box.append(halo);   // over the shard: the picture is its gleams and sparkles as well as the glow round it
  }
  return box;
}

// An Archon shard's card, shown while a shard is pointed at: the shard itself, large, with a tauforged one's halo and
// glow (no mod frame: the owner, s46), its name, "ARCHON SHARD" with its colour, and what it gives. opts: { words (what
// it gives, when the page knows better than the shard's own stat name) }.
function shardCard(shard, opts) {
  const o = opts || {}, B = PantheonBlocks;
  if (!shard || !shard.colour) return null;
  // What it gives, with its numbers (PantheonBlocks.shardGives); a buff Pantheon has no numbers for shows its name
  // and says so.
  const g = B.shardGives(shard), gives = o.words || g.words;
  const lines = [gives ? gives.charAt(0).toUpperCase() + gives.slice(1) : 'Nothing chosen', !o.words && !g.known && gives ? 'Pantheon has no numbers for this buff.' : null,
    shard.tauforged ? 'Tauforged: half as much again as a plain shard.' : null].filter(Boolean);
  const art = shardPicture(shard, 'xl');
  art.removeAttribute('title');
  return el('div', { class: 'shard-card' + (shard.tauforged ? ' shard-card-tau' : '') + ' shard-card-' + String(shard.colour).toLowerCase(), role: 'img', 'aria-label': B.shardName(shard) + ': ' + lines.join(' ') },
    el('div', { class: 'shard-card-art' }, art), el('div', { class: 'shard-card-name' }, B.shardName(shard)),
    el('div', { class: 'shard-card-kind' }, 'ARCHON SHARD \u00b7 ' + String(shard.colour).toUpperCase()), ...lines.map(l => el('div', { class: 'shard-card-line' }, l)));
}

// A faction or syndicate with its emblem (the game's own picture) before its name; a faction with no emblem in DE's
// list is its name alone. size: 's' (24 px) or 'm'. kind: 'faction' (default) or 'syndicate'.
function emblemBadge(name, size, kind) {
  const B = PantheonBlocks, id = kind === 'syndicate' ? B.syndicateEmblemId(name) : B.factionEmblemId(name);
  return el('span', { class: 'badge badge-' + (kind || 'faction') }, id ? itemPicture(id, size || 's', '') : null, el('span', {}, String(name || '')));
}
function factionBadge(name, size) { return emblemBadge(name, size, 'faction'); }
function syndicateBadge(name, size) { return emblemBadge(name, size, 'syndicate'); }

// What is fitted to an owned item, as small pictures with counts, for the upgrade screen's title: Forma (plain,
// Omni, Umbra), the Exilus adapter, the arcane adapter (weapons), the Focus lens. entry: the arsenal entry of the
// account; kind: 'warframe', 'primary', 'secondary' or 'melee'. A thing not fitted is drawn dimmed.
// more: { incarnon: { id (the adapter's game id, for its picture), name } } for a weapon that takes an Incarnon Genesis adapter.
function fittingsStrip(entry, kind, more) {
  if (!entry || typeof PantheonAccount === 'undefined') return null;
  const f = PantheonAccount.fittings(entry), frame = kind === 'warframe';
  const chip = (pic, text, title, off) => el('span', { class: 'fit-chip' + (off ? ' fit-off' : ''), title }, pic, text == null ? null : el('b', {}, String(text)));
  const strip = el('span', { class: 'fit-strip', role: 'group', 'aria-label': 'Fitted to this ' + (frame ? 'Warframe' : 'weapon') });
  // First what doubles the capacity: the Orokin Reactor (a Warframe) or Catalyst (a weapon).
  strip.append(chip(coreItem(frame ? 'reactor' : 'catalyst', 's', frame ? 'Orokin Reactor' : 'Orokin Catalyst'), null, f.doubled ? (frame ? 'Orokin Reactor' : 'Orokin Catalyst') + ' fitted: twice the mod capacity.' : 'No ' + (frame ? 'Orokin Reactor' : 'Orokin Catalyst') + '.', !f.doubled));
  strip.append(chip(coreItem('forma', 's', 'Forma'), f.plain, f.forma + ' Forma used in all' + (f.umbra || f.omni ? '; ' + f.plain + ' of them plain' : '') + '.', !f.plain));
  strip.append(chip(coreItem('auraForma', 's', 'Omni Forma'), f.omni, f.omni ? f.omni + ' slot' + (f.omni === 1 ? '' : 's') + ' with every polarity (Omni Forma).' : 'No Omni Forma: no slot carries every polarity.', !f.omni));
  strip.append(chip(coreItem('umbraForma', 's', 'Umbra Forma'), f.umbra, f.umbra ? f.umbra + ' slot' + (f.umbra === 1 ? '' : 's') + ' made Umbra (Umbra Forma).' : 'No Umbra Forma.', !f.umbra));
  strip.append(chip(coreItem(frame ? 'exilusWarframe' : 'exilusWeapon', 's', 'Exilus adapter'), null, f.exilus ? 'Exilus adapter fitted.' : 'No Exilus adapter.', !f.exilus));
  if (!frame) strip.append(chip(coreItem(kind === 'melee' ? 'arcaneAdapterMelee' : kind === 'secondary' ? 'arcaneAdapterSecondary' : 'arcaneAdapterPrimary', 's', 'Arcane adapter'), null, f.arcaneAdapter ? 'Arcane adapter fitted.' : 'No arcane adapter.', !f.arcaneAdapter));
  const inc = more && more.incarnon;
  if (inc) {
    const c = chip(inc.id ? itemPicture(inc.id, 's', inc.name) : null, null, f.incarnon ? inc.name + ' fitted.' : 'No Incarnon adapter (' + inc.name + ').', !f.incarnon);
    c.classList.add('fit-incarnon');
    c.append(el('span', {}, f.incarnon ? 'Incarnon' : 'No Incarnon'));
    strip.append(c);
  }
  strip.append(f.lens ? chip(itemPicture(f.lens.id, 's', f.lens.name), null, f.lens.name + ' fitted.', false) : el('span', { class: 'fit-chip fit-off fit-text'}, 'No lens'));
  if (f.lens) strip.lastChild.append(el('span', {}, f.lens.name));
  return strip;
}

// The one overlay a slot is configured in (its mod or arcane and the rank). It closes when the page says so (Done),
// when the player clicks beside it or presses Escape; closed(…) tells the page, which forgets the open slot. A page
// that draws itself again while a slot is open calls show() again with the new content: the overlay stays open and
// the box in use keeps the keyboard.
const slotOverlay = (() => {
  let dlg = null, onClosed = null, opener = null;
  // (a11y pass) The slot that opened it gets the keyboard back when it closes: the page draws its grid again when a slot
  // is picked and when it closes, so the button that had focus is gone and the browser put focus on the page's start
  // (each mod picked by keyboard began again from the top). Found again by its slot ('data-slot', 'data-evo').
  const openerOf = n => {
    if (!n || !n.closest) return null;
    const slot = n.closest('[data-slot]'), evo = n.closest('[data-evo]');
    return { node: n, sel: slot ? '[data-slot="' + slot.dataset.slot + '"] button' : evo ? '[data-evo="' + evo.dataset.evo + '"]' : null };
  };
  const giveBack = was => {
    // only while focus is lost (on the page's start): not when the player has gone on elsewhere
    const at = document.activeElement;
    if (!was || (at && at !== document.body && at.isConnected && !(dlg && dlg.contains(at)))) return;
    const to = was.node.isConnected ? was.node : (was.sel ? document.querySelector(was.sel) : null);
    if (to && typeof to.focus === 'function') to.focus({ preventScroll: true });
  };
  const close = tell => {
    if (!dlg || !dlg.open) return;
    const cb = onClosed, was = opener;
    onClosed = null; opener = null;
    dlg.close();
    dlg.replaceChildren();
    if (tell && cb) cb();
    giveBack(was);
  };
  const ensure = () => {
    if (dlg) return dlg;
    dlg = el('dialog', { class: 'slot-overlay', 'aria-label': 'Configure this slot' });
    // The dialog itself is only clicked on its backdrop: its content is a box inside it.
    dlg.addEventListener('mousedown', e => { if (e.target === dlg) close(true); });
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(true); });
    document.body.append(dlg);
    return dlg;
  };
  return {
    show(nodes, closed) {
      const d = ensure();
      const using = d.open && d.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
      // A card picker that is drawn again for the same slot stays where it was scrolled to, with what was typed in it.
      const before = d.open ? d.querySelector('.slot-picker') : null, kept = before && before.spState ? before.spState() : null;
      if (!d.open) opener = openerOf(document.activeElement);
      onClosed = closed || null;
      d.replaceChildren(el('div', { class: 'slot-overlay-in' }, ...nodes));
      if (!d.open) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
      const picker = d.querySelector('.slot-picker');
      if (picker && picker.spRestore) { if (kept && kept.label === picker.spState().label) picker.spRestore(kept); else picker.spReveal(); }
      const again = using && [...d.querySelectorAll('select, input, button')].find(n => n.getAttribute('aria-label') === using && !n.disabled);
      const first = again || d.querySelector('select, input');
      if (first) first.focus({ preventScroll: true });
    },
    close() { close(false); },
    done() { close(true); },
    isOpen() { return !!(dlg && dlg.open); }
  };
})();
// What a slot's overlay holds: its name, the open card (when filled), the pickers, and Done.
function slotOverlayContent(title, openCard, pickers) {
  return [el('div', { class: 'slot-overlay-head' }, el('h3', {}, title), el('button', { class: 'btn btn-main', type: 'button', onclick: () => slotOverlay.done() }, 'Done')),
    el('div', { class: 'slot-overlay-body' }, openCard ? el('div', { class: 'bench-open' }, openCard) : null, pickers)];
}

// Which rank a click on a rank pip gives: the pip's own number; the first pip clicked again at rank 1 gives rank 0
// (and at rank 0 gives rank 1), so every rank from 0 up can be reached.
function pipRank(pip, rank) { return pip === 1 && rank === 1 ? 0 : pip; }

// Everything a slot can take, as cards in two rows that scroll sideways. Clicking a card puts it in the slot; the one
// in the slot is marked and has its rank pips under it, to click (see pipRank).
// o: { kind ('mod' | 'arcane'), label (the slot's name), items ([{ id, item (the entry in DE's export), rank (the rank
// it is put in at; its top rank when left out), max (the highest rank that can be picked: "yours is rank 3"), name,
// card (a node drawn instead of the item's own card), rankless (no rank to pick here: a Riven) }]),
// current ({ id, rank } or null), onPick (id, or null to empty the slot), onRank (rank), width (px of a mod card, 128),
// extra (nodes under the rows) }.
// The node has spState() / spRestore(state) / spReveal() for the overlay, which keeps it in place when drawn again.
function slotPicker(o) {
  const B = PantheonBlocks, arcane = o.kind === 'arcane', width = Number(o.width) || 128, cur = o.current || null;
  const rows = el('div', { class: 'sp-rows', role: 'listbox', 'aria-label': 'What fits ' + o.label });
  for (const it of o.items || []) {
    const on = !!cur && cur.id === it.id;
    const top = it.rankless || !it.item ? 0 : (arcane ? B.arcaneModel(it.item, 0).maxRank : B.maxRank(it.item));
    const max = it.max == null ? top : Math.max(0, Math.min(top, it.max));
    const rank = Math.max(0, Math.min(top, on ? Number(cur.rank) || 0 : (it.rank == null ? top : it.rank)));
    const name = it.name || (it.item && it.item.name) || '';
    const face = it.card || (arcane ? arcaneCard(it.item, rank, { compact: true, width: 84 }) : modCard(it.item, rank, { compact: true, width, name: it.name }));
    const text = (name + ' ' + (it.item ? B.statLines(it.item, rank).join(' ') : '')).toLowerCase();
    const tile = el('div', { class: 'sp-item' + (on ? ' sp-on' : ''), 'data-id': it.id, 'data-text': text },
      el('button', { class: 'sp-card', type: 'button', role: 'option', 'aria-selected': String(on), 'aria-label': name, onclick: () => { if (!on) o.onPick(it.id); } }, face));
    const ranks = el('div', { class: 'sp-ranks' + (arcane ? ' sp-ranks-arcane' : '') });
    if (on && top > 0) {
      ranks.setAttribute('role', 'group');
      ranks.setAttribute('aria-label', 'Rank of ' + name + ': ' + rank + ' of ' + top);
      for (let n = 1; n <= top; n++) {
        const pip = el('button', { class: 'sp-pip' + (n <= rank ? ' on' : ''), type: 'button', 'aria-label': 'Rank ' + n, 'aria-pressed': String(n === rank),
          onclick: () => o.onRank(pipRank(n, rank)) });
        if (n > max) pip.disabled = true;
        ranks.append(pip);
      }
    }
    tile.append(ranks);
    rows.append(tile);
  }
  const tiles = [...rows.children];
  const count = el('span', { class: 'dim sp-count', role: 'status' });
  const find = el('input', { class: 'field sp-find', type: 'search', placeholder: 'Find by name or effect', 'aria-label': 'Find what fits ' + o.label });
  const filter = () => {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const t of tiles) { const hit = words.every(w => t.dataset.text.includes(w)); t.hidden = !hit; if (hit) shown++; }
    count.textContent = shown === tiles.length ? tiles.length + ' fit this slot' : shown + ' of ' + tiles.length + ' shown';
  };
  find.addEventListener('input', () => { filter(); rows.scrollLeft = 0; });
  filter();
  // The mouse wheel moves the rows sideways.
  rows.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && rows.scrollWidth > rows.clientWidth) { rows.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  const curItem = cur && (o.items || []).find(it => it.id === cur.id);
  const now = cur ? el('span', { class: 'sp-now' }, 'In the slot: ', el('b', {}, (curItem && (curItem.name || (curItem.item && curItem.item.name))) || 'something that no longer fits'),
    curItem && !curItem.rankless && curItem.item ? ', rank ' + cur.rank : '') : el('span', { class: 'sp-now dim' }, 'The slot is empty. Click a card to put it in.');
  const node = el('div', { class: 'slot-picker' },
    el('div', { class: 'sp-bar' }, find, count, cur ? el('button', { class: 'btn btn-secondary', type: 'button', 'aria-label': 'Empty ' + o.label, onclick: () => o.onPick(null) }, 'Empty this slot') : null),
    rows, el('div', { class: 'sp-foot' }, now, cur && curItem && !curItem.rankless ? el('span', { class: 'dim' }, 'Click the pips under its card to set the rank.') : null),
    ...(o.extra || []));
  node.spState = () => ({ label: o.label, scroll: rows.scrollLeft, find: find.value });
  node.spRestore = s => { find.value = s.find || ''; filter(); rows.scrollLeft = s.scroll || 0; };
  // First shown: the card in the slot is brought to the middle of the rows.
  node.spReveal = () => { const t = rows.querySelector('.sp-on'); if (t) rows.scrollLeft = Math.max(0, t.offsetLeft - (rows.clientWidth - t.offsetWidth) / 2); };
  return node;
}

// The capacity bar of the upgrade screen: "CAPACITY left/total" over a bar; red when over.
function capacityBar(cap) {
  const c = PantheonBlocks.capacityModel(cap);
  return el('div', { class: 'cap-bar' + (c.over ? ' cap-over' : ''), role: 'img', 'aria-label': 'Capacity ' + c.text + (c.over ? ', over by ' + c.over : '') },
    el('div', { class: 'cap-line' }, el('span', {}, 'CAPACITY'), el('b', { title: 'Capacity left / total, as the game writes it. Mods use ' + c.used + '.' }, c.text)),
    // The bar is what is left, as in the game (s57): full on an empty build, shorter with every mod; full and red when over.
    el('div', { class: 'cap-track' }, el('i', { style: 'width:' + (c.over ? 100 : (1 - c.share) * 100).toFixed(1) + '%' })),
    c.over ? el('div', { class: 'cap-note' }, 'Over capacity by ' + c.over + '.') : null);
}

// A build laid out like the game's upgrade screen: capacity on top; aura / stance / Exilus over the mods in two rows
// (a melee weapon's stance and Exilus slots over the two middle columns, like a Warframe's aura and Exilus); the arcanes in a column on the right of the mods, and under
// them a gun's Exilus slot; the shards under. noStance: a melee weapon with no stance slot (an exalted one).
// A card grows to its open form (art, text, what it fits) while it is pointed at or has the keyboard's focus; the
// node returned also has openCard(key), the open card of a slot, for a page that shows the selected slot large. b: { kind ('warframe' | 'melee' | 'gun' | 'plain'), capacity ({ used, total, remaining }),
// aura, stance, exilus (a slot), auras (2: a second aura slot, `aurab`), mods ([slot]), arcanes ([{ arcane, rank } or null]), shards ([shard]),
// selected (a slot key), onSlot (key => ..., makes every card a button), onPolarity ((key, polarity) => ..., makes the
// polarity and name under a mod, aura, stance or Exilus slot a button with a menu of polarities), width (px of one card, 150) }.
// A slot is null (empty, no polarity) or { mod, rank, polarity (the slot's own), name, text, drain, lacking }; a slot with a
// polarity and no mod is { polarity }. Slot keys: 'aura', 'stance', 'exilus', 'mod0'..., 'arcane0'..., 'shard0'...
// Drag and drop inside Pantheon (redesign, s57): a slot's card or a mod from a tray, moved with the mouse, a pen or a
// finger (pointer events, so it works the same in every browser and on a touch screen; nothing is dragged out of the
// page and nothing from outside is taken). A drag starts once the pointer has moved 6 px with the button held; a
// picture of what is dragged follows it; a place that takes it is marked; letting go there drops it. Escape cancels.
// A press that does not move stays a click.
//   dragSource(node, () => what): what is { slot: key } or { item: id, name }.
//   dropTarget(node, { accept: what => bool, drop: what => ..., cls: the class that marks it (default 'drop-ok') }).
const pointerDrag = (() => {
  const targets = new WeakMap();
  let live = null; // { what, from, ghost, over, startX, startY, started, id }
  const targetAt = (x, y) => { let n = document.elementFromPoint(x, y); while (n && !targets.has(n)) n = n.parentElement; return n; };
  // A mod over a slot that takes it: the slot shows what the mod would cost there (the game's way, s57), coloured by
  // how it fits the slot's polarity (data-pol on the slot).
  const C = () => (typeof PantheonCapacity !== 'undefined' ? PantheonCapacity : null);
  const cost = n => {
    const mod = live.what.mod, c = C();
    if (!mod || !c || !n.hasAttribute('data-pol')) return null;
    return c.drain(mod, live.what.rank, n.getAttribute('data-pol') || '');
  };
  const mark = n => {
    if (live.over === n) return;
    if (live.over) { live.over.classList.remove(targets.get(live.over).cls); live.over.removeAttribute('data-would'); live.over.classList.remove('would-match', 'would-mismatch'); }
    live.over = n;
    if (!n) return;
    n.classList.add(targets.get(n).cls);
    const d = cost(n);
    if (d) { n.setAttribute('data-would', String(Math.abs(d.drain))); if (d.fit !== 'neutral') n.classList.add('would-' + d.fit); }
  };
  // While a mod is held, every slot it could go on whose polarity it does not match has its polarity marked red.
  const tint = on => {
    const mod = live && live.what.mod, c = C();
    for (const n of document.querySelectorAll('.pol-miss')) n.classList.remove('pol-miss');
    if (!on || !mod || !c) return;
    for (const n of document.querySelectorAll('[data-pol]')) {
      const t = targets.get(n);
      if (t && t.accept(live.what) && c.fit(n.getAttribute('data-pol'), mod.polarity) === 'mismatch') n.classList.add('pol-miss');
    }
  };
  const end = (drop) => {
    const d = live;
    if (!d) return;
    const over = d.over;
    if (d.started) { mark(null); tint(false); }
    live = null;
    document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', cancel, true); document.removeEventListener('keydown', key, true);
    if (d.scroller) clearInterval(d.scroller);
    if (!d.started) return;
    if (d.ghost) d.ghost.remove();
    d.from.classList.remove('bg-dragging');
    // The click that follows letting go is not a click on what was dragged.
    const eat = e => { e.stopPropagation(); e.preventDefault(); };
    document.addEventListener('click', eat, true); setTimeout(() => document.removeEventListener('click', eat, true), 0);
    if (drop && over && over !== d.from) { const t = targets.get(over); if (t.accept(d.what)) t.drop(d.what); }
  };
  function move(e) {
    if (!live || e.pointerId !== live.id) return;
    if (!live.started) {
      if (Math.hypot(e.clientX - live.startX, e.clientY - live.startY) < 6) return;
      live.started = true;
      live.from.classList.add('bg-dragging');
      if (typeof infoCard !== 'undefined' && infoCard.hide) infoCard.hide();
      if (typeof cardFloat !== 'undefined') cardFloat.hide();
      // What is held: a mod as the game shows it, its picture with its drain (s57); else its picture and name.
      const pic = live.from.querySelector('.mc-artimg, .arcane-sym'), drain = live.what.mod ? live.from.querySelector('.mc-drain-in') : null;
      live.ghost = pic && live.what.mod
        ? el('div', { class: 'drag-ghost drag-ghost-card', 'aria-hidden': 'true' }, pic.cloneNode(false), drain ? el('span', { class: 'drag-ghost-drain' }, ...[...drain.childNodes].map(c => c.cloneNode(true))) : null)
        : el('div', { class: 'drag-ghost', 'aria-hidden': 'true' }, pic ? pic.cloneNode(false) : null, el('span', {}, live.what.name || ''));
      document.body.append(live.ghost);
      tint(true);
    }
    e.preventDefault();
    live.ghost.style.left = e.clientX + 'px'; live.ghost.style.top = e.clientY + 'px';
    live.x = e.clientX; live.y = e.clientY;
    hover();
    // Held near the top or bottom of the window, the page scrolls, so a slot and the tray far apart can both be reached.
    const edge = 48, dir = e.clientY < edge ? -1 : e.clientY > window.innerHeight - edge ? 1 : 0;
    if (dir && !live.scroller) live.scroller = setInterval(() => { if (!live) return; window.scrollBy(0, dir * 14); hover(); }, 16);
    if (!dir && live.scroller) { clearInterval(live.scroller); live.scroller = null; }
  }
  function hover() { const n = targetAt(live.x, live.y); mark(n && targets.get(n).accept(live.what) ? n : null); }
  function up(e) { if (live && e.pointerId === live.id) end(true); }
  function cancel() { end(false); }
  function key(e) { if (e.key === 'Escape' && live) { e.preventDefault(); end(false); } }
  return {
    source(node, getWhat) {
      node.classList.add('drag-source');
      node.addEventListener('pointerdown', e => {
        if (live || e.button !== 0) return;
        live = { what: getWhat(), from: node, startX: e.clientX, startY: e.clientY, started: false, id: e.pointerId, over: null };
        document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', cancel, true); document.addEventListener('keydown', key, true);
      });
      // The browser's own drag of a picture or text would take over the pointer: not here.
      node.addEventListener('dragstart', e => e.preventDefault());
    },
    target(node, t) { targets.set(node, { accept: t.accept || (() => true), drop: t.drop, cls: t.cls || 'drop-ok' }); },
    get dragging() { return !!(live && live.started); }
  };
})();
function dragSource(node, getWhat) { pointerDrag.source(node, getWhat); return node; }
function dropTarget(node, t) { pointerDrag.target(node, t); return node; }
// A mod in a tray that can be dragged onto a slot (or clicked: onPick). item: { id, name }.
function trayMod(item, onPick) {
  return dragSource(el('button', { class: 'tray-mod', type: 'button', 'aria-description': 'Drag onto a slot, or click to put it in the first empty slot that takes it', onclick: () => onPick(item.id) }, item.name), () => ({ item: item.id, name: item.name }));
}
// The open card of something pointed at, floating over the page (the game's way, s57, seen in its Arsenal: a compact
// card grows into its full card in place, from its middle, in about a third of a second, a little past its size and
// back). It floats over everything, so a card in a row that scrolls is not cut off. make: () => the open card.
const cardFloat = (() => {
  let box = null, owner = null, pending = null;
  const hide = () => { if (box) { box.remove(); box = null; owner = null; } };
  const show = (node, make) => {
    if (owner === node || (typeof pointerDrag !== 'undefined' && pointerDrag.dragging)) return;
    hide();
    const card = make();
    if (!card) return;
    owner = node;
    box = el('div', { class: 'card-float', 'aria-hidden': 'true' }, card);
    // (2026-12-19, display audit) in a modal dialog (the slot picker) the card joins the dialog, or it is drawn under it
    (typeof pantheonLayerOf === 'function' ? pantheonLayerOf(node) : document.body).append(box);
    const r = node.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, pad = 8;
    const x = Math.max(pad, Math.min(window.innerWidth - w - pad, r.left + r.width / 2 - w / 2));
    // In place, from the card's middle; a card in a bottom row grows upwards, one near the top downwards.
    const y = Math.max(pad, Math.min(window.innerHeight - h - pad, r.top + r.height / 2 - h / 2));
    box.style.left = x + 'px'; box.style.top = y + 'px';
    box.style.transformOrigin = (r.left + r.width / 2 - x) + 'px ' + (r.top + r.height / 2 - y) + 'px';
    if (card.scrollText) card.scrollText.start();
  };
  window.addEventListener('scroll', hide, true);
  return {
    attach(node, make) {
      // (2026-12-19, the owner: "...get in the way of clicking on things") the card comes once the pointer has rested on
      // the mod (PANTHEON_TIP_DELAY), not while it passes over the tray on its way to a slot; none while a menu is open
      let wait = null;
      const now = () => { clearTimeout(wait); wait = null; if (pending === now) pending = null; if (node.isConnected && !(typeof pantheonPopupOpen === 'function' && pantheonPopupOpen())) show(node, make); };
      const later = () => { clearTimeout(wait); pending = now; wait = setTimeout(now, typeof PANTHEON_TIP_DELAY === 'number' ? PANTHEON_TIP_DELAY : 600); };
      node.addEventListener('mouseenter', later);
      node.addEventListener('focus', () => { let kb = true; try { kb = node.matches(':focus-visible'); } catch (e) { } if (kb) show(node, make); });
      node.addEventListener('mouseleave', () => { clearTimeout(wait); if (pending === now) pending = null; if (owner === node) hide(); });
      node.addEventListener('blur', () => { if (owner === node) hide(); });
      node.addEventListener('pointerdown', () => { clearTimeout(wait); if (pending === now) pending = null; hide(); });
    },
    hide,
    // the card waiting for the pointer to rest, now (the tests call it rather than wait)
    flush() { if (pending) pending(); }
  };
})();
// A question as the game asks it before REMOVE ALL (s57, seen in its Arsenal): a dark box whose thin gold lines run
// out to both sides of the window, the words, then OK and CANCEL in gold over a line, the rest of the page dimmed.
// Escape or a click beside it is CANCEL. Returns a promise of true (OK) or false.
function gameConfirm(message, okText) {
  return new Promise(resolve => {
    const dlg = el('dialog', { class: 'game-confirm', 'aria-label': message });
    const done = v => { if (!dlg.isConnected) return; dlg.close(); dlg.remove(); resolve(v); };
    const ok = el('button', { class: 'gc-btn gc-ok', type: 'button', onclick: () => done(true) }, okText || 'OK');
    const no = el('button', { class: 'gc-btn', type: 'button', onclick: () => done(false) }, 'CANCEL');
    dlg.append(el('div', { class: 'gc-lines gc-left', 'aria-hidden': 'true' }), el('div', { class: 'gc-lines gc-right', 'aria-hidden': 'true' }),
      el('div', { class: 'gc-box' }, el('p', { class: 'gc-text' }, message), el('div', { class: 'gc-buttons' }, ok, no)));
    dlg.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    dlg.addEventListener('mousedown', e => { if (e.target === dlg) done(false); });
    document.body.append(dlg);
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    no.focus();
  });
}
// The game's REMOVE ALL button (s57): asks first (gameConfirm), then calls onYes.
function removeAllButton(onYes, what) {
  return el('button', { class: 'btn btn-secondary btn-small remove-all', type: 'button', 'data-remove-all': '1', 'aria-description': 'Take off ' + (what || 'every mod') + ' on this build',
    onclick: () => gameConfirm('Are you sure you want to remove all the installed ' + (what || 'mods') + ' in the current config?').then(yes => { if (yes) onYes(); }) }, 'REMOVE ALL');
}
// A number as the game's upgrade screen shows a changed stat (s57): "370 ▸ 740", the value with nothing fitted in
// orange-red, a small arrow, the value now in green. The value alone when it did not change (or base is unknown).
function wasNow(base, now, text) {
  const b = Number(base), n = Number(now);
  if (base == null || !Number.isFinite(b) || !Number.isFinite(n) || Math.abs(b - n) < 5e-4 * Math.max(1, Math.abs(n))) return text(now);
  return el('span', { class: 'stat-change' + (n < b ? ' stat-down' : ''), 'aria-description': 'With nothing fitted: ' + text(base) },
    el('span', { class: 'stat-was' }, text(base)), el('span', { class: 'stat-arrow', 'aria-hidden': 'true' }, '▸'), el('span', { class: 'stat-now' }, text(now)));
}
// A slot or card that shows a mod: it grows into the mod's open card while pointed at (cardFloat), and its own small
// tooltip is left out. For the benches that draw their own slots (companion, vehicle, Railjack, the Loadout tab).
function modGrows(node, mod, rank) {
  if (!node || !mod) return node;
  node.removeAttribute('title');
  const card = node.querySelector('.modcard');
  if (card) card.removeAttribute('title');
  cardFloat.attach(node, () => modCard(mod, rank, { width: 200 }));
  return node;
}
// A card in the tray's collection (the game's upgrade screen, s57): the compact card of a mod or an arcane, which grows
// to its open card while pointed at, is dragged onto a slot, or is clicked (onPick). it: { id, name, item (DE's entry),
// rank, kind ('mod' | 'arcane') }.
function trayCard(it, onPick) {
  const arcane = it.kind === 'arcane', B = PantheonBlocks;
  const top = arcane ? B.arcaneModel(it.item, 0).maxRank : B.maxRank(it.item);
  const rank = Math.max(0, Math.min(top, it.rank == null ? top : Number(it.rank) || 0));
  const face = arcane ? arcaneCard(it.item, rank, { compact: true, width: 50 }) : modCard(it.item, rank, { compact: true, width: 128, name: it.name });
  face.removeAttribute('title');
  // it.mark: a small mark of the page's own over the card (a Plexus Battle or Tactical mod's type, as the game draws it).
  const node = el('button', { class: 'tray-card' + (arcane ? ' tray-card-arcane' : ''), type: 'button', 'aria-label': it.name + (it.markText ? ' (' + it.markText + ')' : '') + (top ? ', rank ' + rank : '') + '. Drag onto a slot, or click to put it in the first empty slot that takes it', onclick: () => onPick(it.id) }, face, it.mark ? el('span', { class: 'tray-mark ' + it.mark, 'aria-hidden': 'true' }) : null);
  cardFloat.attach(node, () => arcane ? arcaneCard(it.item, rank, {}) : modCard(it.item, rank, { width: 200, name: it.name }));
  return dragSource(node, () => ({ item: it.id, name: it.name, mod: arcane ? null : it.item, rank }));
}
// The tray under a build (redesign, s57): every thing that fits the build and is not on it yet, with a search box that
// filters it without drawing the page again. o: { label ('Mods'), items: [{ id, name }], taken (a Set of ids on the
// build), query ({ get, set }: the typed text, kept by the page), onPick(id) (a click), onRemove(key) (a slot's card
// dropped on the tray), removable(key) (whether that slot's thing may be taken off this way) }.
// Items that carry their DE entry (item, with rank and kind) are drawn as the game's collection: compact cards in two
// rows that scroll sideways (the mouse wheel scrolls them too), more drawn as the rows are scrolled.
// (s57) Each tray's filter and sort, kept while the page is open (by the tray's label).
const TRAY_STATE = new Map();
function modTray(o) {
  const box = el('input', { class: 'field field-small', type: 'search', placeholder: 'Find a mod', 'aria-label': 'Find a ' + (o.label || 'mod').toLowerCase().replace(/s$/, '') + ' to put on a slot', value: o.query ? o.query.get() : '' });
  const cards = (o.items || []).length > 0 && o.items.every(x => x.item);
  const list = el('div', { class: 'tray-list' + (cards ? ' tray-cards' : '') });
  const plain = s => (typeof PantheonPages !== 'undefined' ? PantheonPages.plain(s) : String(s).toLowerCase());
  const STEP = 40;
  let shown = [], drawn = 0;
  const more = () => {
    const next = shown.slice(drawn, drawn + STEP);
    drawn += next.length;
    list.append(...next.map(x => trayCard(x, o.onPick)));
  };
  // (s57, seen in the game's upgrade screen, 2026-12-06) Over the cards, the game's filter row: ALL, then only the kinds
  // the fitting mods include, in its order (AURA, AUGMENT, EXILUS, the polarities, RIVEN), its label naming the open
  // filter or the one pointed at; and its SORT (NAME, RANK, DRAIN, POLARITY, RARITY; DRAIN first).
  const st = TRAY_STATE.get(o.label || 'Mods') || { filter: 'all', sort: 'drain' };
  TRAY_STATE.set(o.label || 'Mods', st);
  const kindsOf = x => {
    const m = x.item || {}, k = new Set(), c = String(m.compatName || '').trim(), id = String(m.uniqueName || x.id || '');
    if (m.type === 'AURA' || /^AURA$/i.test(c)) k.add('aura');
    if ((m.type === 'WARFRAME' && c && !/^(WARFRAME|ANY|AURA)$/i.test(c)) || /AugmentCard$/.test(id)) k.add('augment');
    if (m.isUtility) k.add('exilus');
    if (m.polarity) k.add(m.polarity);
    if (/\/Randomized\//.test(id) || x.riven) k.add('riven');
    return k;
  };
  const RAR = { COMMON: 1, UNCOMMON: 2, RARE: 3, LEGENDARY: 4 };
  const drainOf = x => Math.abs(Number((x.item || {}).baseDrain) || 0) + (Number(x.rank) || 0);
  const SORTS = { name: (a, b) => 0, rank: (a, b) => (b.rank || 0) - (a.rank || 0), drain: (a, b) => drainOf(b) - drainOf(a),
    polarity: (a, b) => String((a.item || {}).polarity || '').localeCompare(String((b.item || {}).polarity || '')),
    rarity: (a, b) => (RAR[(b.item || {}).rarity] || 0) - (RAR[(a.item || {}).rarity] || 0) };
  const fill = () => {
    const words = plain(box.value).split(/\s+/).filter(Boolean);
    shown = o.items.filter(x => !(o.taken && o.taken.has(x.id)) && words.every(q => plain(x.name).includes(q)) && (!cards || st.filter === 'all' || kindsOf(x).has(st.filter)));
    if (cards) shown.sort((a, b) => (SORTS[st.sort] || SORTS.drain)(a, b) || String(a.name).localeCompare(String(b.name)));
    if (!shown.length) { list.replaceChildren(el('span', { class: 'dim' }, 'Nothing that fits matches.')); return; }
    if (cards) { list.replaceChildren(); drawn = 0; list.scrollLeft = 0; more(); return; }
    list.replaceChildren(...shown.slice(0, 80).map(x => trayMod(x, o.onPick)),
      ...(shown.length > 80 ? [el('span', { class: 'dim' }, (shown.length - 80) + ' more: type to narrow them down')] : []));
  };
  if (cards) {
    list.addEventListener('scroll', () => { if (drawn < shown.length && list.scrollLeft + list.clientWidth > list.scrollWidth - 400) more(); });
    list.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && list.scrollWidth > list.clientWidth) { list.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  }
  box.addEventListener('input', () => { if (o.query) o.query.set(box.value); fill(); });
  let filterRow = null;
  if (cards) {
    const P = PantheonPictures, have = new Set();
    for (const x of o.items) for (const k of kindsOf(x)) have.add(k);
    const FILTERS = [['aura', 'AURA', pictureStamp(P.CORE + 'tray-aura.png')], ['augment', 'AUGMENT', pictureStamp(P.CORE + 'tray-augment.png')], ['exilus', 'EXILUS', pictureStamp(P.CORE + 'tray-exilus.png')],
      ...['AP_ATTACK', 'AP_DEFENSE', 'AP_TACTIC', 'AP_POWER', 'AP_WARD', 'AP_PRECEPT', 'AP_UMBRA', 'AP_ANY'].map(p => [p, String(P.POLARITY_FILE[p] || p).toUpperCase(), P.polarityUrl(p)]),
      ['riven', 'RIVEN', pictureStamp(P.CORE + 'tray-riven.png')]].filter(f => have.has(f[0]));
    if (st.filter !== 'all' && !have.has(st.filter)) st.filter = 'all';
    const nameOf = k => k === 'all' ? 'ALL' : (FILTERS.find(f => f[0] === k) || [0, 'ALL'])[1];
    const label = el('div', { class: 'tray-filter-name' }, nameOf(st.filter));
    const btn = (k, name, icon) => {
      const b = el('button', { class: 'tray-filter' + (st.filter === k ? ' on' : ''), type: 'button', 'aria-label': name, 'aria-pressed': String(st.filter === k),
        onclick: () => { st.filter = k; for (const n of filterRow.querySelectorAll('.tray-filter')) { const on = n === b; n.classList.toggle('on', on); n.setAttribute('aria-pressed', String(on)); } label.textContent = name; fill(); } },
        el('span', { class: 'tray-filter-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + icon + ');mask-image:url(' + icon + ')' }));
      b.addEventListener('mouseenter', () => { label.textContent = name; });
      b.addEventListener('mouseleave', () => { label.textContent = nameOf(st.filter); });
      return b;
    };
    const sort = el('select', { class: 'field field-small tray-sort', 'aria-label': 'Sort the mods' }, ...[['name', 'NAME'], ['rank', 'RANK'], ['drain', 'DRAIN'], ['polarity', 'POLARITY'], ['rarity', 'RARITY']].map(([v, l]) => {
      const opt = el('option', { value: v }, l); if (st.sort === v) opt.selected = true; return opt; }));
    sort.addEventListener('change', () => { st.sort = sort.value; fill(); });
    filterRow = el('div', { class: 'tray-filters' }, el('div', { class: 'tray-filter-box' }, label,
      el('div', { class: 'tray-filter-icons', role: 'group', 'aria-label': 'Filter the mods' }, btn('all', 'ALL', pictureStamp('/img/mods/tabs/all.png')), ...FILTERS.map(f => btn(f[0], f[1], f[2])))), sort);
  }
  fill();
  // o.onRemoveAll: the game's REMOVE ALL (it asks first); o.removeAllWhat: what it takes off, in words ('mods').
  const tray = el('div', { class: 'tray' + (cards ? ' tray-collection' : ''), role: 'group', 'aria-label': (o.label || 'Mods') + ' to put on a slot' },
    el('div', { class: 'tray-head' }, el('b', {}, o.label || 'Mods'), box, o.onRemoveAll ? removeAllButton(o.onRemoveAll, o.removeAllWhat) : null, el('span', { class: 'dim' }, 'Drag onto a slot, or click for the first empty slot that takes it. Drag between slots to move or swap. Drag a slot’s card here to take it off.')), filterRow, list);
  dropTarget(tray, { cls: 'tray-drop', accept: what => what.slot != null && (!o.removable || o.removable(what.slot)), drop: what => o.onRemove(what.slot) });
  return tray;
}

function buildGrid(b) {
  const B = PantheonBlocks, mods = b.mods || [], arcanes = b.arcanes || [], shards = b.shards || [];
  const C = typeof PantheonCapacity !== 'undefined' ? PantheonCapacity : null;
  const width = Number(b.width) || 150;
  const plan = B.gridPlan(b.kind || 'plain', { mods: Math.max(mods.length, b.kind === 'plain' ? mods.length : 8), arcanes: b.arcanes ? arcanes.length : undefined, shards: shards.length, auras: b.auras, stance: b.noStance ? false : undefined, exilus: b.noExilus ? false : undefined });
  // A slot is its card (a button when the page takes clicks: onSlot opens it for configuring) and, under it, the
  // slot's polarity and name (a button when the page lets the polarity be changed: onPolarity(key, polarity)).
  const hasPolarity = key => /^(mod\d+|aura|aurab|exilus|stance)$/.test(key);
  // more: slots of something else that acts on this build (a weapon's "From your Warframe": the aura and two arcanes),
  // drawn as a row of their own under the grid. { title, slots: [{ key, label, mod, rank } or { key, label, arcane, rank }] }.
  const more = (b.more && b.more.slots) || [], moreOf = key => more.find(s => s.key === key);
  // b.labels: { slot key: name } for slots the page names itself (an Arch-gun's PRIMARY and SECONDARY arcanes).
  const labelOf = key => { const m = moreOf(key); return m ? m.label : (b.labels && b.labels[key]) || B.slotLabel(key); };
  const wrap = (key, face, under, filled) => {
    const cls = 'bg-slot bg-slot-' + key.replace(/\d+$/, '') + (filled ? '' : ' bg-empty') + (b.selected === key ? ' bg-selected' : '');
    // warnings: { slot key: words } (PantheonNeeds.audit): what is in the slot needs something this config lacks.
    const warn = filled ? (b.warnings || {})[key] : '';
    // (a11y pass) a filled slot says what its card says (rank, drain, fit), not the mod's name alone
    const faceCard = filled && face && face.nodeType === 1 ? (face.matches('.modcard') ? face : face.querySelector('.modcard')) : null;
    const what = labelOf(key) + (filled ? ': ' + ((faceCard && faceCard.getAttribute('aria-label')) || filled) : ': empty') + (warn ? '. Warning: ' + warn : '');
    const card = b.onSlot ? el('button', { class: 'bg-face', type: 'button', 'aria-label': what, onclick: () => b.onSlot(key) }, face) : el('div', { class: 'bg-face' }, face);
    const below = Array.isArray(under) ? under : [under];
    const node = el('div', { class: cls + (warn ? ' bg-warned' : ''), 'data-slot': key }, card);
    if (b.onDrop) dragSlot(node, key, filled);
    if (warn) node.append(el('span', { class: 'bg-warn', role: 'img', 'aria-label': 'Warning', title: warn }, '!'));
    if (b.onPolarity && hasPolarity(key) && C) {
      const btn = el('button', { class: 'bg-under bg-polbtn', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Polarity of ' + B.slotLabel(key) }, ...below);
      btn.addEventListener('click', () => {
        const old = node.querySelector('.bg-polmenu');
        if (old) { old.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
        const pick = p => el('button', { class: 'bg-polpick', type: 'button', onclick: () => { const m = node.querySelector('.bg-polmenu'); if (m) m.remove(); btn.setAttribute('aria-expanded', 'false'); b.onPolarity(key, p); } }, polaritySymbol(p) || el('span', { class: 'bg-nopol' }), el('span', {}, p ? C.polarityName(p) : 'None'));
        const menu = el('div', { class: 'bg-polmenu', role: 'menu', 'aria-label': 'Polarity of ' + B.slotLabel(key) }, pick(''), ...C.PICKABLE.map(pick));
        node.append(menu);
        btn.setAttribute('aria-expanded', 'true');
        // A click anywhere else puts the menu away.
        const away = e => { if (!menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) { menu.remove(); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', away, true); } };
        document.addEventListener('mousedown', away, true);
      });
      node.append(btn);
    } else node.append(el('div', { class: 'bg-under' }, ...below));
    return node;
  };
  // Drag and drop (redesign, s57): with b.onDrop, a filled slot whose key b.canDrag(key) allows can be picked up, and
  // every slot b.canDrop(key) allows takes a drop (and is marked only for what b.accepts(key, what) says it takes, when
  // given). b.onDrop(toKey, what) gets what was dropped: { slot: key } for
  // another slot's card, { item: id } for a mod from the page's own tray (pointerDrag). The page decides what it means.
  function dragSlot(node, key, filled) {
    if (filled && (!b.canDrag || b.canDrag(key))) dragSource(node, () => ({ slot: key, name: filled, mod: modOf(key), rank: rankOf(key) }));
    if (b.canDrop && !b.canDrop(key)) return;
    dropTarget(node, { cls: 'bg-drop-ok', accept: what => what.slot !== key && (!b.accepts || b.accepts(key, what)), drop: what => b.onDrop(key, what) });
  }
  // The card in a slot shows itself large when pointed at, so it needs no tooltip of its own as well.
  const quiet = card => { card.removeAttribute('title'); return card; };
  const cell = key => {
    const n = /\d+$/.exec(key), i = n ? Number(n[0]) : 0;
    const x = moreOf(key);
    if (x) {
      const label = el('span', { class: 'bg-label' }, x.label);
      if (x.arcane) return expands(wrap(key, quiet(arcaneCard(x.arcane, x.rank, { compact: true })), label, x.arcane.name), key);
      if (x.mod) return expands(wrap(key, quiet(modCard(x.mod, x.rank, { compact: true, width })), label, x.mod.name), key);
      return wrap(key, 'arcane' in x ? el('div', { class: 'bg-hole bg-hole-arcane' }) : el('div', { class: 'bg-hole', style: '--mc-s:' + (width / 256).toFixed(4) }), label, '');
    }
    if (/^arcane/.test(key)) {
      const a = arcanes[i];
      const node = wrap(key, a && a.arcane ? quiet(arcaneCard(a.arcane, a.rank, { compact: true })) : el('div', { class: 'bg-hole bg-hole-arcane' }, labelOf(key)), b.labels && b.labels[key] ? el('span', { class: 'bg-label' }, b.labels[key]) : null, a && a.arcane ? a.arcane.name : '');
      return expands(node, key);
    }
    // A shard shows its card while pointed at, like a mod (its own small tooltip is left out).
    if (/^shard/.test(key)) { const node = wrap(key, quiet(shardPicture(shards[i], 'm')), null, shards[i] ? B.shardName(shards[i]) : ''); return shards[i] ? expands(node, key) : node; }
    const s = /^mod/.test(key) ? mods[i] : b[key];
    const pol = s && s.polarity;
    const under = [polaritySymbol(pol) || el('span', { class: 'bg-nopol', 'aria-label': 'No polarity' }), el('span', { class: 'bg-label' }, B.slotLabel(key))];
    // lacking: why the account cannot fit this as shown ("not owned", "yours is rank 3"), said under the card.
    if (s && s.lacking) under.push(el('span', { class: 'bg-lack', 'aria-description': 'You don\'t have this: ' + s.lacking }, s.lacking));
    // data-pol: the slot's polarity, for what a held mod would cost there (pointerDrag).
    const polOn = node => { node.setAttribute('data-pol', pol || ''); return node; };
    if (s && s.mod) return polOn(expands(wrap(key, quiet(modCard(s.mod, s.rank, { compact: true, width, slotPolarity: pol || '', drain: s.drain, name: s.name, text: s.text })), under, s.name || s.mod.name), key));
    // An empty slot is a pane of frosted glass with its polarity in its top corner, as in the game.
    const mark = polaritySymbol(pol);
    return polOn(wrap(key, el('div', { class: 'bg-hole', style: '--mc-s:' + (width / 256).toFixed(4) }, mark ? el('span', { class: 'bg-hole-pol' }, mark) : null), under, ''));
  };
  // The open form of what is in a slot (a mod's full card, an arcane's card with its text), or null for an empty one.
  const openCard = (key, w) => {
    const n = /\d+$/.exec(key), i = n ? Number(n[0]) : 0;
    const x = moreOf(key);
    if (x) return x.arcane ? arcaneCard(x.arcane, x.rank, {}) : x.mod ? modCard(x.mod, x.rank, { width: w || 200 }) : null;
    if (/^arcane/.test(key)) { const a = arcanes[i]; return a && a.arcane ? arcaneCard(a.arcane, a.rank, {}) : null; }
    if (/^shard/.test(key)) return shards[i] ? shardCard(shards[i], { width: w || 200 }) : null;
    const s = /^mod/.test(key) ? mods[i] : b[key];
    return s && s.mod ? modCard(s.mod, s.rank, { width: w || 200, slotPolarity: s.polarity || '', drain: s.drain, name: s.name, text: s.text }) : null;
  };
  // The mod in a slot (null for an arcane, a shard or an empty slot), and how many pieces of a set the build has: the
  // mods in this grid plus b.setPieces ({ set id: pieces on other gear }).
  const modOf = key => { const x = moreOf(key); if (x) return x.mod || null; if (/^(arcane|shard)/.test(key)) return null; const n = /\d+$/.exec(key), s = /^mod/.test(key) ? mods[n ? Number(n[0]) : 0] : b[key]; return (s && s.mod) || null; };
  const rankOf = key => { const x = moreOf(key); if (x) return x.rank; const n = /\d+$/.exec(key), s = /^mod/.test(key) ? mods[n ? Number(n[0]) : 0] : b[key]; return s ? s.rank : 0; };
  const piecesOf = id => mods.concat([b.exilus, b.aura, b.aurab, b.stance]).filter(s => s && s.mod && s.mod.modSet === id).length + (Number((b.setPieces || {})[id]) || 0);
  // Pointing at a filled slot, or reaching it with the keyboard, shows its open card over the grid. The card is made
  // the first time it is wanted.
  function expands(node, key) {
    let pop = null;
    const show = () => {
      if (!pop) {
        const card = openCard(key); if (!card) return;
        // A set mod: what its set gives, under the card, with the line for the pieces this build has marked.
        const slotMod = modOf(key), setPanel = slotMod && slotMod.modSet ? setBonusPanel(slotMod, piecesOf(slotMod.modSet), b.sets) : null;
        // A warning (see `warnings`): its words under the card.
        const warn = (b.warnings || {})[key], warnPanel = warn ? el('span', { class: 'bg-warn-text' }, el('b', {}, 'Check this. '), warn) : null;
        pop = el('span', { class: 'bg-pop' + (setPanel ? ' bg-pop-wide' : ''), 'aria-hidden': 'true' }, ...[warnPanel ? el('span', { class: 'bg-pop-col' }, card, warnPanel) : card, setPanel].filter(Boolean)); node.append(pop);
        if (card.scrollText) { node.addEventListener('mouseenter', card.scrollText.start); node.addEventListener('mouseleave', card.scrollText.stop); node.addEventListener('focusin', card.scrollText.start); node.addEventListener('focusout', card.scrollText.stop); card.scrollText.start(); }
      }
      // Near the top of the window the card opens downwards, so it is never cut off.
      pop.classList.toggle('bg-pop-below', node.getBoundingClientRect().top < 330);
    };
    node.addEventListener('mouseenter', show);
    node.addEventListener('focusin', show);
    return node;
  }
  const grid = el('div', { class: 'build-grid bg-' + (b.kind || 'plain') + (b.auras === 2 ? ' bg-two-auras' : '') + (b.noStance ? ' bg-no-stance' : ''), style: '--bg-w:' + width + 'px' });
  if (b.capacity) grid.append(capacityBar(b.capacity));
  // (The shard slots are hexagons in a V, as on the game's screen: the row says how many there are.)
  // b.beforeTop: a node of the page's own, drawn left of the first slot of the top row (left of the aura).
  const rowOf = row => el('div', { class: 'bg-row bg-row-' + row.row + (row.row === 'shards' ? ' bg-shards-' + row.keys.length : '') + (row.row === 'top' && b.beforeTop ? ' bg-row-lead' : '') },
    ...(row.row === 'top' && b.beforeTop ? [el('div', { class: 'bg-lead' }, b.beforeTop)] : []), ...row.keys.map(cell));
  const main = el('div', { class: 'bg-main' }, ...plan.filter(r => /^(top|mods)/.test(r.row)).map(rowOf));
  // Beside the mods: the arcanes, and under them a gun's Exilus slot.
  const aside = plan.filter(r => r.row === 'arcanes' || r.row === 'side'), sh = plan.find(r => r.row === 'shards');
  grid.append(el('div', { class: 'bg-body' }, main, aside.length ? el('div', { class: 'bg-aside' }, ...aside.map(rowOf)) : null));
  // Under the mods, in this order (the owner's, s45): `under` (a row of the page's own: a weapon's Incarnon
  // evolutions), `more` (slots from elsewhere: "From your Warframe"), then the Archon shards. more.head and shardsHead
  // are nodes for a section's heading (a switch beside its name); with one, the heading shows even with no slots.
  if (b.under) grid.append(b.under);
  const moreHead = b.more && (b.more.head || b.more.title);
  if (more.length || (b.more && b.more.head)) grid.append(el('div', { class: 'bg-more', role: 'group', 'aria-label': (b.more.label || (typeof b.more.title === 'string' ? b.more.title : '')) || 'Other slots' },
    ...[moreHead ? el('div', { class: 'bg-more-title' }, moreHead) : null, more.length ? rowOf({ row: 'more', keys: more.map(s => s.key) }) : null].filter(Boolean)));
  const shardsHead = b.shardsHead || (sh && b.shardsTitle);
  if (shardsHead) grid.append(el('div', { class: 'bg-more-title bg-shards-title' }, shardsHead));
  if (sh) grid.append(rowOf(sh));
  grid.openCard = openCard;
  return grid;
}

// A sub-tab bar under a page's title. page: the page's id (the last tab is remembered per page, in this browser);
// tabs: [{ id, label, draw: () => node or [nodes], count (optional small number beside the label) }];
// opts: { open (a tab to open now, over the remembered one), onChange (id => ...) }. A tab with bare: true has nothing
// in it now (costs without a goal): the page opens on the first tab with something, until the player picks the bare one.
// Only the panel under the bar is drawn again when the tab changes, and the page stays where it was scrolled to; a
// page that is drawn again as a whole comes back on the same tab (it is remembered).
const bareTabPicked = {};   // page -> the bare tab the player opened by hand since Pantheon started
function subTabs(page, tabs, opts) {
  const B = PantheonBlocks, o = opts || {}, ids = tabs.map(t => t.id);
  const isBare = id => { const t = tabs.find(x => x.id === id); return !!(t && t.bare); };
  let current = B.pickTab(ids, B.rememberedTab(page), o.open);
  const steppedOver = !o.open && isBare(current) && bareTabPicked[page] !== current && tabs.some(t => !t.bare);
  if (steppedOver) current = tabs.find(t => !t.bare).id;
  const bar = el('div', { class: 'subtabs', role: 'tablist' });
  const panel = el('div', { class: 'subtab-panel', role: 'tabpanel', tabindex: '0' });
  const root = el('div', { class: 'subtabs-wrap', 'data-page': page }, bar, panel);
  const buttons = new Map();
  let drawnOnce = false;
  const show = (id, focus) => {
    const tab = tabs.find(t => t.id === id);
    if (!tab) return;
    const y = typeof window !== 'undefined' ? window.scrollY : 0, changed = id !== current || !panel.childNodes.length;
    current = id;
    for (const [tid, btn] of buttons) { btn.setAttribute('aria-selected', String(tid === id)); btn.tabIndex = tid === id ? 0 : -1; }
    panel.setAttribute('aria-labelledby', buttons.get(id).id);
    // Hold the panel's height while it is swapped, so the page below does not jump up and back.
    const h = panel.offsetHeight;
    if (h) panel.style.minHeight = h + 'px';
    const made = tab.draw ? tab.draw() : null;
    panel.replaceChildren(...(Array.isArray(made) ? made : [made]).filter(n => n != null && n !== false));
    panel.style.minHeight = '';
    if (typeof window !== 'undefined' && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    if (focus) buttons.get(id).focus();
    if (changed) {
      // The remembered tab stays the player's own while the page only stepped over it.
      if (!(steppedOver && !drawnOnce)) { B.rememberTab(page, id); if (isBare(id)) bareTabPicked[page] = id; else delete bareTabPicked[page]; }
      drawnOnce = true;
      if (o.onChange) o.onChange(id);
    }
  };
  tabs.forEach(t => {
    const btn = el('button', { class: 'subtab', type: 'button', role: 'tab', id: 'subtab-' + page + '-' + t.id, onclick: () => show(t.id, false) }, t.label,
      t.count == null ? null : el('span', { class: 'subtab-count' }, typeof t.count === 'number' ? t.count.toLocaleString(PantheonFormat.locale()) : String(t.count)));
    btn.addEventListener('keydown', e => { const to = B.tabByKey(ids, t.id, e.key); if (to) { e.preventDefault(); show(to, true); } });
    buttons.set(t.id, btn);
    bar.append(btn);
  });
  if (current) show(current, false);
  root.showTab = id => show(id, false);
  root.currentTab = () => current;
  return root;
}

// Plan 22 (s48): a page built as a row of sections (each a <section> with an <h2>) sorted under sub-tabs by the
// sections' titles. parts: the page's nodes in order; tabs: [{ id, label, titles: [a title, or a RegExp on it], count,
// empty (the words for a tab with nothing in it) }]. What comes before the first sorted section stays above the tabs,
// anything else after them. top: a node shown first on that tab (the page's filters, on the tabs they act on; one node
// may serve several tabs, since one is drawn at a time). With no section to sort, the page is returned as it is.
function sectionsToTabs(page, parts, tabs) {
  if (typeof subTabs !== 'function') return parts;
  const head = [], tail = [], groups = new Map(tabs.map(t => [t.id, t.top ? [t.top] : []]));
  let seen = false;
  for (const p of parts) {
    const h = p && p.tagName === 'SECTION' ? p.querySelector('h2') : null, text = h ? h.textContent : null;
    const tab = text == null ? null : tabs.find(t => t.titles.some(x => (x instanceof RegExp ? x.test(text) : x === text)));
    if (tab) { groups.get(tab.id).push(p); seen = true; } else (seen ? tail : head).push(p);
  }
  if (!seen) return parts;
  return head.concat([subTabs(page, tabs.map(t => ({ id: t.id, label: t.label, count: t.count,
    draw: () => (groups.get(t.id).length ? groups.get(t.id) : [el('p', { class: 'dim' }, t.empty || 'Nothing to show here yet.')]) })))], tail);
}

// ---- Plan 22, the owner's second rule (2026-11-27): a "Clear selection" button on every view that fills in when
// something is picked (a weapon, a Warframe, an enemy, an item page, a filter). One shared block, so the button
// reads and looks the same everywhere and sits beside what was picked. A view registers itself once with
// clearPlace({ id, page, label, picked(), clear(), pick() }): picked() says whether anything is picked; clear()
// empties the view, forgets the pick and draws the starting view; pick() picks something by script (only the
// sweep below uses it). The view then puts clearSelection(id) where the button belongs: it is there only while
// something is picked.
const clearPlaces = [];
function clearPlace(def) {
  const i = clearPlaces.findIndex(p => p.id === def.id);
  if (i >= 0) clearPlaces[i] = def; else clearPlaces.push(def);
  return def;
}
function clearSelection(id) {
  const place = clearPlaces.find(p => p.id === id);
  let picked = false;
  try { picked = !!(place && place.picked()); } catch (e) { picked = false; }
  if (!picked) return null;
  return el('button', { class: 'btn btn-quiet clear-selection', type: 'button', 'data-clear': id, 'aria-description': 'Empty this view and go back to how it starts',
    onclick: () => { try { place.clear(); } catch (e) { /* the view draws itself again on its next visit */ } } }, '\u2715 Clear selection');
}
// A spot that keeps the button current for a view that redraws only part of itself: spot.refresh() after each change.
function clearSelectionSpot(id) {
  const spot = el('span', { class: 'clear-spot' });
  spot.refresh = () => spot.replaceChildren(...[clearSelection(id)].filter(Boolean));
  spot.refresh();
  return spot;
}
// For developers: the test of every place (pick, the button is there, press it, the view is empty and the button
// gone, and it stays so after leaving the page and coming back). Run in the page with game data loaded.
async function clearSelectionSweep(pause, only, patience) {
  const rest = ms => new Promise(r => setTimeout(r, ms)), out = [], wait = pause || 700;
  const button = id => document.querySelector('[data-clear="' + id + '"]');
  for (const p of clearPlaces) {
    if (only && !only.includes(p.id)) continue;
    const row = { id: p.id, picked: false, button: false, cleared: false, gone: false, stays: false, error: '' };
    try {
      await p.pick(); await rest(wait);
      row.picked = !!p.picked();
      // A view that is still working something out (Thoth and Athena measure every build first) draws its button after.
      for (let waited = 0; !button(p.id) && waited < (patience || 0); waited += 500) await rest(500);
      const b = button(p.id);
      row.button = !!b;
      if (b) b.click();
      await rest(wait);
      row.cleared = !p.picked(); row.gone = !button(p.id);
      if (p.page && typeof show === 'function') { show('home'); await rest(200); show(p.page); await rest(wait); row.stays = !p.picked() && !button(p.id); }
    } catch (e) { row.error = String((e && e.message) || e); }
    out.push(row);
  }
  return out;
}
// Opens the sub-tab whose label matches (the sweep's pick functions use it).
function clearSweepTab(pattern) {
  const b = [...document.querySelectorAll('.subtab')].find(x => pattern.test(x.textContent));
  if (b) b.click();
  return !!b;
}
