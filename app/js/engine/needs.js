// Pantheon engine: what an equipped mod or arcane needs to happen before it does anything, checked against what the
// config can do (session s46; the owner: "audit a config's equipped items that require an interaction against what
// that config can actually do ... a warning exclamation next to it with a hover tip explaining").
//
// A need is read from the item's own text (DE's export), never from a list of names: "While invisible", "when using
// abilities to inflict Heat Status", "On Cold Status Effect", "While Overshields Active", "Standing in a zone created
// by a Residual Arcane" and so on (needsOf). Each need is then looked for in the config (check): the Warframe's
// abilities with its Helminth ability (the wiki's ability table: descriptions, number rows with their damage types,
// categories), its passive, the other mods and arcanes on it, the weapon build's own damage types, and the loadout's
// other gear where the account says it. A warning is given only when a source was looked for and not found; what
// could not be looked at (which companion goes with a config, a squad mate, another weapon's mods) is said in the
// warning's words, not guessed.
//
// Sources for the rules (wiki pages read 2026-11-26): Arcane Hot Shot and Primary Frostbite (a status from abilities
// or "from any source": abilities that inflict it, exalted weapons modded for it, Helminth abilities, frames with
// many or variable elements), Arcane Crepuscular (while invisible; Wisp's passive counts), Cascadia Overcharge
// (overshields: Augur mods, Shield Charger, abilities), Arcane Truculence (Overguard gained), Theorem Demulcent
// (a Residual arcane's zone).
// Pure functions; no dependencies.
'use strict';

(function (global) {
  // (s54) Tau and its combinations (Bind, Marrow, Rend) join the list from engine/damage.js, so a mod or arcane that
  // waits for one of those statuses is checked against the loadout like the rest.
  // (normalise, 2026-12-19) From engine/damage.js, the one list: the elements, the physical types, Tau and its own.
  const ELEMENTS = global.PantheonDamage.ELEMENTAL.concat(global.PantheonDamage.PHYSICAL, ['Tau'], global.PantheonDamage.TAU_COMBINED);
  const EL = '(' + ELEMENTS.join('|') + ')';
  // Warframes whose abilities can apply nearly any status: many status effects at once (Citrine, Koumei, Voruna) or an
  // element the player chooses (Lavos, Chroma). Wiki, Arcane Hot Shot and Primary Frostbite notes.
  const ANY_STATUS_FRAMES = ['Citrine', 'Koumei', 'Voruna', 'Lavos', 'Chroma'];
  // Warframes the wiki names as inflicting a status with their abilities though the ability table's rows do not carry
  // that damage type (Wisp's Sol Gate is listed as Radiation only; traps and mirrors): Arcane Hot Shot's notes for
  // Heat, Primary Frostbite's for Cold.
  const WIKI_STATUS_FRAMES = { Heat: ['Ember', 'Nezha', 'Protea', 'Uriel', 'Gauss', 'Wisp', 'Temple', 'Follie', 'Mirage'], Cold: ['Frost', 'Yareli', 'Gauss', 'Narin', 'Follie', 'Mirage'] };
  // Abilities that make the Warframe invisible though the table's words for them do not say "invisible": Octavia's
  // Metronome (its Nocturne buff) and Wukong's Cloud Walker (wiki category "Stealth Abilities"; that category also
  // holds abilities that only blind or silence, so it is not used as a whole).
  const INVISIBLE_ABILITIES = ['Metronome', 'Cloud Walker'];
  const plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const baseName = n => PantheonCodex.frameBaseOf(n);
  const list = names => (names.length <= 2 ? names.join(' and ') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

  // An item's text at its top rank, tags and line breaks removed.
  function textOf(item) {
    const levels = (item && item.levelStats) || [];
    const top = levels[levels.length - 1];
    return plain(((top && top.stats) || []).join(' '));
  }

  // What an item needs: [{ key, element (for the status needs), own (true: only this weapon's own hits count), words
  // (the item's own wording of it) }]. Keys: 'invisible', 'abilityStatus', 'weaponStatus', 'overshields', 'overguard',
  // 'shields', 'residual', 'archgun', 'channelled'. An item that gives itself what it needs has no need (an augment
  // of the ability that makes you invisible; a mod that both makes you invisible and rewards it).
  function needsOf(item) {
    const t = textOf(item), out = [];
    // An augment belongs to its ability: what it speaks of, the ability brings.
    if (!t || /Augment\s*:/i.test(t)) return out;
    const add = (key, extra) => { if (!out.some(n => n.key === key && n.element === (extra && extra.element))) out.push(Object.assign({ key }, extra || {})); };
    let m;
    if (/while invisible/i.test(t) && !/become(s)? invisible|invisible to enemies|Augment\s*:/i.test(t)) add('invisible', { words: 'while invisible' });
    if ((m = new RegExp('abilities to inflict ' + EL + ' Status', 'i').exec(t)) || (m = new RegExp(EL + ' Status Effects? inflicted on enemies by Abilities', 'i').exec(t)) ||
        (m = new RegExp('abilities that (?:deal|inflict) (?:an? )?' + EL + ' status', 'i').exec(t))) add('abilityStatus', { element: cap(m[1]), words: cap(m[1]) + ' status from your abilities' });
    // (s53) "Abilities that deal Electricity Damage ..." (the Archon mods) wait for the damage, not for its status.
    else if ((m = new RegExp('abilities that deal (?:an? )?' + EL + ' Damage', 'i').exec(t))) add('abilityStatus', { element: cap(m[1]), damage: true, words: cap(m[1]) + ' damage from your abilities' });
    else if (/Status Effects from Abilities grant/i.test(t)) add('abilityStatus', { element: null, words: 'status effects from your abilities' });
    if ((m = new RegExp('On Weapon ' + EL + ' Status Effect', 'i').exec(t)) || (m = new RegExp('On Melee ' + EL + ' Status', 'i').exec(t)) ||
        (m = new RegExp(EL + ' Status chance on your Melee Weapon', 'i').exec(t)) || (m = new RegExp('^On ' + EL + ':').exec(t))) add('weaponStatus', { element: cap(m[1]), own: true, words: cap(m[1]) + ' status from this weapon' });
    else if ((m = new RegExp('On ' + EL + ' Status Effect', 'i').exec(t)) || (m = new RegExp('per ' + EL + ' Status', 'i').exec(t)) ||
        (m = new RegExp('afflicted by \\d+ stacks of ' + EL, 'i').exec(t)) || (m = new RegExp('affected by ' + EL + ' Status', 'i').exec(t))) add('weaponStatus', { element: cap(m[1]), own: false, words: cap(m[1]) + ' status on the enemy' });
    if (/While Overshields Active/i.test(t)) add('overshields', { words: 'overshields' });
    if (/gaining [\d,]+ or more Overguard/i.test(t)) add('overguard', { words: 'gaining Overguard' });
    if (/While Shields are Active|for every \d+ current Shields|On Shield Break|On Shield Damaged|applied to Max Shields/i.test(t) && !/Remove all Shields/i.test(t)) add('shields', { words: 'shields' });
    // A mod that is about your own shields and nothing else (Redirection, Fast Deflection, Catalyzing Shields, Brief
    // Respite): every line of it speaks of shield capacity, recharge, the shield gate or energy turned to shields. A
    // mod with another part (Vigor's health, Boreal's Hatred's Efficiency) still does something without shields.
    const topStats = ((item && item.levelStats) || []).slice(-1)[0];
    const lines = [].concat(...((topStats && topStats.stats) || []).map(s => String(s).split(/\r?\n/))).map(plain).filter(Boolean);
    if (lines.length && lines.every(l => /Shields? (Capacity|Recharge)|Shield Gate|to Shields/i.test(l) && !/Enem/i.test(l))) add('shields', { words: 'shields' });
    if (/zone created by a Residual Arcane/i.test(t)) add('residual', { words: 'a Residual arcane\'s zone' });
    if (/On Archgun Equipped/i.test(t)) add('archgun', { words: 'an Archgun in the loadout' });
    if (/per active channeled ability/i.test(t)) add('channelled', { words: 'a channelled ability' });
    return out;
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); }

  // Everything the wiki's table says about an ability, as one lower-case text (description, rows' labels and texts).
  const abilityWords = a => plain([a.description].concat((a.stats || []).map(r => (r.label || '') + ' ' + (r.text || ''))).join(' ')).toLowerCase();
  const abilityDeals = (a, element) => (a.stats || []).some(r => (r.damageTypes || []).includes(element)) || (a.categories || []).includes(element + ' Damage');
  const isExalted = a => (a.categories || []).some(c => c === 'Exalted Weapon' || c === 'Ability Weapons');

  // Plan 20 11b item 12 (s48): the status types a Warframe's own abilities deal, for the weapon planner's "statuses my
  // Warframe applies". table: the wiki's ability table; frameName: "Ember", "Ember Prime". Returns { types: [status
  // names, in ELEMENTS' order], by: { type: the ability (or the words) that gives it }, any: true for a Warframe that
  // can apply nearly any status (ANY_STATUS_FRAMES: its own types are still listed, the rest are the player's to tick),
  // known: false when the table has no such Warframe }. A type counts when an ability's row carries that damage type or
  // its page is in that type's damage category (as the warnings above read it), or the wiki names the Warframe for it.
  function frameStatuses(table, frameName) {
    const t = table || {}, f = (t.frames || {})[frameName] || (t.frames || {})[baseName(frameName)];
    const out = { types: [], by: {}, any: ANY_STATUS_FRAMES.includes(baseName(frameName)), known: !!f };
    if (!f) return out;
    const kit = (f.abilities || []).map(a => (typeof a === 'string' ? a : a && a.name)).map(n => (n && (t.abilities || {})[n] ? Object.assign({ name: n }, t.abilities[n]) : null)).filter(Boolean);
    for (const el of ELEMENTS) {
      const ab = kit.find(a => abilityDeals(a, el));
      if (ab) out.by[el] = ab.name;
      else if ((WIKI_STATUS_FRAMES[el] || []).includes(baseName(frameName))) out.by[el] = 'its abilities (the wiki names it)';
      if (out.by[el]) out.types.push(el);
    }
    return out;
  }

  // The context a need is checked in:
  //   frame: { name, shield (base shields; null when not known), passive (text) } or null when the Warframe is not known;
  //   abilities: the kit as played, the Helminth ability in its slot ([{ name, description, stats, categories }]);
  //   frameItems: the mods and arcanes on the Warframe ([{ name, levelStats }]);
  //   weapon: { name, types: { Heat: 12, ... } (the build's damage per type), statusChance } for an item on a weapon;
  //   loadout: { known, residual: [names of Residual arcanes on its weapons], archgun: bool } or null.
  // Returns { ok: true | false | null (could not be looked at), by: what gives it, why: the warning's words }.
  function check(need, ctx, item) {
    const c = ctx || {}, frame = c.frame || null, kit = c.abilities || [], name = (item && item.name) || 'This';
    const others = (c.frameItems || []).filter(x => x && x !== item && x.name !== name);
    const fname = frame ? frame.name : '';
    const kitNames = kit.length ? list(kit.map(a => a.name)) : '';
    const yes = by => ({ ok: true, by });
    const no = why => ({ ok: false, why });
    const unknown = { ok: null };
    // (Plan 29, s53) The rest of the loadout, when the page describes it (describe() below): the other weapons as
    // they are modded, what is fitted on them, the companion. A companion's own weapon acts for the companion.
    const g = c.gear || null, gearMine = g ? (g.list || []).filter(x => !x.companion || x.slot === c.self) : [];
    const fittedOn = rx => { for (const x of gearMine) { const f = (x.fitted || []).find(i => i && i !== item && rx.test(textOf(i))); if (f) return f.name + ' on ' + x.name; } return ''; };
    // An exalted weapon whose build is known deals a status only if it is modded for it; Secondary Encumber on it
    // adds a second, random one, so it reaches every kind (the owner's correction, 2026-11-27).
    // (damageOnly: the item waits for the damage itself, so no status chance is asked for, and a random second
    // status from Secondary Encumber does not help.)
    const exaltedDeals = (el, damageOnly) => {
      const ex = gearMine.filter(x => x.exalted);
      const hit = ex.find(x => (el ? (x.types[el] || 0) > 0 : Object.keys(x.types).length > 0) && (damageOnly || x.status > 0)) || (damageOnly ? null : ex.find(x => x.status > 0 && (x.fitted || []).some(i => i && i.name === 'Secondary Encumber')));
      return hit ? { name: hit.name } : ex.length && ex.every(x => x.typesKnown) ? { none: true } : null;
    };

    if (need.key === 'invisible') {
      if (!frame) return unknown;
      const ab = kit.find(a => /invisib|cloak/.test(abilityWords(a)) || INVISIBLE_ABILITIES.includes(a.name));
      if (ab) return yes(ab.name);
      if (/invisib/i.test(frame.passive || '')) return yes(fname + '\'s passive');
      const giver = others.find(x => /become(s)? invisible|invisible to enemies|invisible for/i.test(textOf(x)));
      if (giver) return yes(giver.name);
      if (g && g.companion && /Shade|Huras/i.test(g.companion.name)) return yes(g.companion.name);
      const onGear = fittedOn(/become(s)? invisible|invisible for/i);
      if (onGear) return yes(onGear);
      return no(name + ' works only while you are invisible, and nothing on this config makes ' + fname + ' invisible: none of its abilities' + (kitNames ? ' (' + kitNames + ')' : '') +
        ', its passive, or the other mods and arcanes on it. A companion can do it (Shade, a Huras Kubrow) and so can Arcane Trickery; ' +
        (g && g.known ? (g.companion ? 'this loadout\'s companion (' + g.companion.name + ') is neither.' : 'this loadout has no companion.') : 'Pantheon cannot see which companion goes with this config.'));
    }
    if (need.key === 'abilityStatus') {
      if (!frame) return unknown;
      const el = need.element;
      const ab = kit.find(a => (el ? abilityDeals(a, el) : (a.stats || []).some(r => (r.damageTypes || []).length)));
      if (ab) return yes(ab.name);
      if (ANY_STATUS_FRAMES.includes(baseName(fname))) return yes(fname + '\'s abilities (set up for it)');
      if (el && (WIKI_STATUS_FRAMES[el] || []).includes(baseName(fname))) return yes(fname + '\'s abilities');
      const exd = exaltedDeals(el, !!need.damage);
      if (exd && exd.name) return yes(exd.name + ' as it is modded');
      const ex = kit.find(isExalted);
      if (ex && !(exd && exd.none)) return yes(ex.name + ' (when modded for it)');
      const aug = el ? others.find(x => new RegExp('Augment\\s*:.*' + el + ' (Damage|Status)', 'i').test(textOf(x))) : null;
      if (aug) return yes(aug.name);
      const exName = (gearMine.find(x => x.exalted) || {}).name || '';
      return no(name + ' needs ' + (el ? el + (need.damage ? ' damage' : ' status') : 'status effects') + ' from your abilities, and none of ' + fname + '\'s abilities here is listed with ' + (el ? el + ' damage' : 'damage that has a status') +
        (kitNames ? ' (' + kitNames + ')' : '') + ', going by the wiki\'s ability table' + (exd && exd.none && exName ? ', nor is ' + exName + ' modded for it here' : '') + '. A Helminth ability that deals it would give it' + (exName ? ', and so would ' + (el || 'an element') + ' on ' + exName : '') + (el ? ' (weapons with ' + el + ' do not count' + (exName ? ', other than ' + exName : '') + ')' : '') + '.');
    }
    if (need.key === 'weaponStatus') {
      const w = c.weapon, el = need.element;
      // (s53) Something on the Warframe that waits for a status on the enemy can be checked once the loadout is known.
      if (!w && !(g && g.known && !need.own)) return unknown;
      if (w && (Number((w.types || {})[el]) || 0) > 0 && (Number(w.statusChance) || 0) > 0) return yes(w.name);
      const combined = !global.PantheonDamage.PHYSICAL.includes(el) ? ' An element that is combined into another (Cold into Viral, say) no longer counts as itself.' : '';
      if (need.own) return no(name + ' needs ' + el + ' status from this weapon, and this build deals no ' + el + ' damage.' + combined);
      // (Plan 29 step 3) Any other weapon of the loadout, as it is modded.
      const other = gearMine.find(x => (x.types[el] || 0) > 0 && x.status > 0);
      if (other) return yes(other.name);
      const exd = exaltedDeals(el);
      if (exd && exd.name) return yes(exd.name + ' as it is modded');
      if (frame) {
        const ab = kit.find(a => abilityDeals(a, el));
        if (ab) return yes(ab.name);
        if (ANY_STATUS_FRAMES.includes(baseName(fname)) || (WIKI_STATUS_FRAMES[el] || []).includes(baseName(fname))) return yes(fname + '\'s abilities (set up for it)');
        const ex = kit.find(isExalted);
        if (ex && !(exd && exd.none)) return yes(ex.name + ' (when modded for it)');
      }
      // A weapon of the loadout whose build was not worked out could still deal it.
      if (g && gearMine.some(x => !x.typesKnown)) return unknown;
      const looked = g && g.known ? 'every weapon of this loadout' + (frame ? ' and ' + fname : '') : frame ? (w ? 'this weapon and ' + fname : fname) : 'this weapon';
      return no(name + ' needs ' + el + ' status on the enemy, and ' + (w ? 'this build deals no ' + el + ' damage' : 'no weapon here deals ' + el + ' damage') + (frame ? ', nor does any of ' + fname + '\'s abilities here' : '') + '.' + combined +
        (g && g.known ? ' Pantheon looked at ' + looked + '; a companion\'s own attacks were not counted.' : ' It can also come from another weapon or a companion' + (frame ? '' : ', or from your Warframe\'s abilities') + '; Pantheon looked only at ' + looked + '.'));
    }
    if (need.key === 'overshields') {
      if (!frame) return unknown;
      if (frame.shield === 0) return no(name + ' works only with overshields, and ' + fname + ' has no shields at all.');
      const ab = kit.find(a => /overshield/.test(abilityWords(a)) || (a.categories || []).includes('Shield Restoration'));
      if (ab) return yes(ab.name);
      const giver = others.find(x => /overshield/i.test(textOf(x)) || /^Augur /.test(x.name));
      if (giver) return yes(giver.name);
      const charger = g && g.companion ? (g.companion.fitted || []).find(i => i && i.name === 'Shield Charger') : null;
      if (charger) return yes('Shield Charger on ' + g.companion.name);
      const augur = fittedOn(/converted to Shields/i);
      if (augur) return yes(augur);
      return no(name + ' works only while you have overshields, and nothing on ' + fname + '\'s config gives them: none of its abilities' + (kitNames ? ' (' + kitNames + ')' : '') +
        ' restores shields, and it has no Augur mod, Brief Respite or Overcharged. A companion\'s Shield Charger or a squad mate can; Pantheon cannot see those.');
    }
    if (need.key === 'overguard') {
      if (!frame) return unknown;
      const ab = kit.find(a => /overguard/.test(abilityWords(a)));
      if (ab) return yes(ab.name);
      const giver = others.find(x => /overguard/i.test(textOf(x)) && !/Overguard imitates/i.test(textOf(x)));
      if (giver) return yes(giver.name);
      // (Plan 29) A weapon arcane that gives Overguard: Secondary Fortifier.
      const onGear = fittedOn(/Gain [\d,.]+ Overguard/i);
      if (onGear) return yes(onGear);
      return no(name + ' needs you to gain Overguard, and nothing on this config gives ' + fname + ' any: none of its abilities' + (kitNames ? ' (' + kitNames + ')' : '') +
        ' or the other mods and arcanes on it. A squad mate\'s ability or Secondary Fortifier on your secondary can; Pantheon cannot see those here.');
    }
    if (need.key === 'shields') {
      if (!frame) return unknown;
      if (frame.shield === 0) return no(name + ' needs shields, and ' + fname + ' has none.');
      const remover = others.find(x => /Remove all Shields/i.test(textOf(x)));
      if (remover) return no(name + ' needs shields, and ' + remover.name + ' on this config removes them all.');
      return frame.shield == null ? unknown : yes(fname + '\'s shields');
    }
    if (need.key === 'residual') {
      let lo = c.loadout;
      // (Plan 29) The loadout as described wins over the account's saved loadouts: it is the one on the page.
      if (g && g.known) { const res = []; for (const x of gearMine) for (const i of x.fitted || []) if (i && /^Residual /.test(i.name || '')) res.push(i.name); lo = { known: true, residual: res, what: 'no weapon in this loadout' }; }
      if (!lo || !lo.known) return unknown;
      if ((lo.residual || []).length) return yes(lo.residual[0]);
      return no(name + ' works only in the zone a Residual arcane leaves (Residual Boils, Malodor, Shock or Viremia, on a Kitgun), and ' + (lo.what || 'no weapon in this loadout') + ' has one fitted.');
    }
    if (need.key === 'archgun') {
      let lo = c.loadout;
      if (g && g.known) lo = { known: true, archgun: !!g.archgun, whatArchgun: 'this loadout has none in its heavy weapon slot' };
      if (!lo || !lo.known) return unknown;
      return lo.archgun ? yes('the loadout\'s Archgun') : no(name + ' works when you take out an Archgun, and ' + (lo.whatArchgun || 'this loadout has none in its heavy weapon slot') + '.');
    }
    if (need.key === 'channelled') {
      if (!frame || !kit.length) return unknown;
      const ab = kit.find(a => a.channelled || (a.categories || []).some(x => x === 'Channeled Abilities' || x === 'Toggled Abilities'));
      return ab ? yes(ab.name) : no(name + ' counts your active channelled abilities, and none of ' + fname + '\'s abilities here is channelled (' + kitNames + ').');
    }
    if (GEAR_KEYS[need.key]) return checkGear(need, c, item);
    return unknown;
  }

  // ---- Plan 29 (session s53): conditions met across the whole loadout ---------------------------------------------
  // The owner's five answers (2026-11-27): met means possible (the loadout holds something that can do it, not how
  // often it happens); everything takes part except squadmates; an unmet bonus is left out of the numbers and keeps
  // its warning; every mod and arcane is reviewed; shown on each slot and as one list.
  //
  // TRIGGERS are read from the item's own words (DE's export, read 2026-11-27: 1,250 mods and arcanes). Each is a
  // thing a piece of gear must be able to do. `self`: on a weapon's own mod or arcane the words mean that weapon
  // ("On Critical Hit" on a rifle mod is the rifle's critical hit); on a Warframe's they mean any weapon carried.
  const TRIGGERS = [
    { key: 'heavyAttack', rx: /\bon (?:your next )?Heavy Attacks?\b|\bHeavy Attack (?:Kill|Hit)s?\b/i, words: 'a heavy attack' },
    { key: 'slam', rx: /\bOn (?:Ground )?Slam\b|:\s*Slam emits/i, words: 'a slam attack' },
    { key: 'finisher', rx: /\bOn Finisher\b/i, words: 'a finisher' },
    { key: 'meleeKill', rx: /\bOn (?:\d+ )?Melee Kills?\b|for each Melee Kill/i, words: 'a melee kill' },
    { key: 'meleeHit', rx: /\bOn Melee (?:Hit|Critical Hit)|\bOn Block\b|\bwhile blocking\b|\bwhen blocking\b|after Warframe blocks/i, words: 'a melee hit or a block' },
    { key: 'combo', rx: /consume all Combo Multipliers|per Combo consumed/i, words: 'a melee combo' },
    { key: 'primaryKill', rx: /\bOn Primary Weapon Kill/i, words: 'a kill with a primary weapon' },
    { key: 'secondaryKill', rx: /\bOn Kill with Secondary Weapon|\bOn swapping to Secondary Weapon/i, words: 'a secondary weapon' },
    { key: 'pistolHeadshot', rx: /\bOn Pistol Weak ?Point/i, words: 'a weak point hit with a secondary weapon' },
    // (s57, the review of what the broad rules filed as "anyone can do it": "Headshots on Eximus enemies", "gain 400%
    // Headshot Critical Chance for your next 2 shots")
    { key: 'headshot', rx: /\bOn (?:Headshot|Weak ?Point)\b|\bHeadshot Kill\b|\bHeadshots on\b|\bHeadshot Critical Chance\b/i, words: 'a headshot or weak point hit', self: true },
    { key: 'aim', rx: /\b(?:when|while) Aiming\b|\bOn aim\b(?! glid)/i, words: 'aiming a gun', self: true },
    { key: 'reload', rx: /\bOn Reload\b|\bupon reloading\b/i, words: 'a reload', self: true },
    { key: 'crit', rx: /\bOn (?:Base )?Critical Hits?\b|\bOn Critical\b/i, words: 'a critical hit', self: true },
    { key: 'statusAny', rx: /\bOn Status Effect\b/i, words: 'a status effect', self: true },
    { key: 'kill', rx: /\bOn (?:Kitgun |shotgun )?Kill\b/i, words: 'a kill', self: true },
    { key: 'hit', rx: /\bOn Hit\b/i, words: 'a hit', self: true },
    { key: 'companion', rx: /\b(?:your|Heal|of) Companions?\b|\bCompanion's\b/i, words: 'a companion' }
  ];
  // Who a Warframe arcane's bonus goes to: "+180% Melee Damage to Melee Weapons" does nothing with no melee weapon.
  // Read only for something fitted on the Warframe (on a weapon the bonus is that weapon's own).
  const RECEIVERS = [
    // (s57, the same review: Melee Exposure's "on Melee strikes", Strain Infection's "Melee Attacks gain")
    { key: 'forMelee', rx: /\bto Melee Weapons\b|\bMelee Damage for \d|Heavy Blades deal|\bon Melee strikes\b|\bMelee Attacks gain\b/i, words: 'a melee weapon to give its bonus to' },
    { key: 'forShotgun', rx: /\bto Shotguns\b/i, words: 'a shotgun to give its bonus to' },
    { key: 'forSniper', rx: /\bto Sniper Rifles\b/i, words: 'a sniper rifle to give its bonus to' },
    { key: 'forGuns', rx: /\bto Primary and Secondary weapons\b|\bPrimary and Secondary Magazine\b/i, words: 'a gun to give its bonus to' },
    // (s57, the same review: Fractalized Reset's reload speed; Eject Magazine's and the like's magazine reloaded when holstered)
    { key: 'forReload', rx: /\bReload Speed\b|\bMagazine Reloaded\b/i, words: 'a weapon that reloads to give its bonus to' },
    { key: 'forPrimary', rx: /\bto Primary Weapons\b|\bPrimary Weapon Damage\b/i, words: 'a primary weapon to give its bonus to' },
    { key: 'forSecondary', rx: /\bto Pistols\b|\bon Secondary Weapon\b|\bwith Dual Pistols\b/i, words: 'a secondary weapon to give its bonus to' }
  ];
  const GEAR_KEYS = {};
  for (const t of TRIGGERS.concat(RECEIVERS)) GEAR_KEYS[t.key] = t;
  // What needs no check: anyone can do it in any loadout (answer 1: met means possible). Each with the words shown.
  const ALWAYS = [
    { key: 'augment', rx: /Augment\s*:/i, words: 'its own ability brings it' },
    { key: 'damaged', rx: /\bOn (?:Health |Shield )?Damaged\b|\bWhen Damaged\b|whenever damaged|\bOn Low Health\b|health (?:falls|drops) below|fatal damage|\bLethal Damage\b|\bOn Predeath\b|\bwhen killed\b|\bOn death\b|\bafter death\b|bleed(?:ing)? ?out|\bReviv|incapacitated|Last Gasp|knocked down|knockdown|staggered|\bOn stun\b|shields are depleted|\bwhen downed\b|struck by/i, words: 'taking damage or going down' },
    { key: 'parkour', rx: /Bullet Jump|Double Jump|Wall Latch|Wall Dash|\bairborne\b|aim glid|\bsliding\b|\bOn Roll\b|\bRoll through\b|\bDodge\b|\bdodging\b|\bcrouch|\bfalling\b|Jump Kick|\bwhile moving\b|\btrick\b|dismounting|per meter/i, words: 'moving, jumping or rolling' },
    { key: 'pickup', rx: /\bPickup\b|\bOrbs?\b|ammo created/i, words: 'a pickup' },
    { key: 'cast', rx: /Ability Cast|\bOn cast\b|\bwhen cast\b|\bcasting\b|using abilities|using an ability|same ability|with abilities|Energy Depleted|current Energy|Max Energy|% Energy|Energy point|\bOn recast\b|summoned minions/i, words: 'casting an ability or spending energy' },
    { key: 'operator', rx: /Void Sling|Transference|Void Mode|\bOperator\b|Void Regen/i, words: 'the Operator' },
    { key: 'equip', rx: /\bOn Equip\b|holster|\bFirst Shot\b|first shot in magazine|magazine is empty|final shot|\bnext shot\b/i, words: 'drawing, holstering or emptying the weapon' },
    { key: 'hack', rx: /\bhack/i, words: 'hacking' },
    { key: 'mercy', rx: /\bMercy\b/i, words: 'a Mercy kill with the Parazon' },
    { key: 'enemy', rx: /\bagainst\b|\bLifted\b|\bFrozen\b|\bprone\b|sleeping|\bEximus\b|enemies (?:are )?within|enemies are nearby|no enemies|\bper enemy\b|for each enemy|for every enemy|enemy hit|enemies hit|afflicted by|affected by|inflicted with|\bmarked\b|Status type affecting|per Cold Status|per stack of|stacks of a combined|Slash Status deals/i, words: 'the state of the enemy' },
    { key: 'ownNumbers', rx: /for every [\d,]+ (?:Max|current)|per Armor point|for each unit of armor|If Armor is above|Ability Strength modifiers|fire rate is below|per round loaded|for each mod from|school mod|per Combo Multiplier|if the companion|per Cyst|per hit\b|for every \d+ Status effects|for every \d+ Warframe Health|Tendril active|Damage dealt to an enemy/i, words: 'your own numbers' },
    { key: 'timing', rx: /\bconsecutive\b|\bon bounce\b|\bon impact\b|\bon contact\b|full charge|while the beam is fired|\bWhile active\b|when it expires|when it runs out|after \d+s\b|on spawn|\bon arrival\b|upon deactivation|while active|while inside the field/i, words: 'how the weapon or ability is used' }
  ];
  const SQUAD = /\bsquad|\ball(?:y|ies)\b|teammate|Affinity Range|\bMaster\b|\bowner\b/i;
  // Words that mark a condition of any kind, for the review: a text that has one and fits no rule is "not understood".
  const GENERIC = /(?:^|[.:]\s*|\s)(?:On|While|Whilst|When|Whenever|After|During|Upon|If|Until)\s+[A-Za-z]|\bfor each\b|\bfor every\b|\beach time\b|\bper (?!second\b)[A-Za-z]/;

  // The triggers and receivers in an item's words: [{ key, words, self }]. onFrame: the item sits on the Warframe
  // (receivers are read only then).
  function conditionsOf(item, onFrame) {
    const t = textOf(item), out = [];
    if (!t || /Augment\s*:/i.test(t)) return out;
    for (const r of TRIGGERS) if (r.rx.test(t)) out.push({ key: r.key, words: r.words, self: !!r.self });
    // "On Pistol Weak Point Kill" is the pistol's weak point, not any gun's.
    if (out.some(c => c.key === 'pistolHeadshot')) { const i = out.findIndex(c => c.key === 'headshot'); if (i >= 0) out.splice(i, 1); }
    if (onFrame) for (const r of RECEIVERS) if (r.rx.test(t)) out.push({ key: r.key, words: r.words, receiver: true, noShotgun: r.key === 'forPrimary' && /Excludes Shotguns/i.test(t) });
    return out;
  }

  // The loadout as the checks see it (plan 29 step 1). parts: { whole (true: every slot of a loadout was looked at;
  // false: only what one bench knows), items: [{ slot, name, weapon (DE's record), result (the weapon maths' answer
  // for its build: perType, statusChance, critChance; optional), fitted: [the mods and arcanes on it], noHeavy (true:
  // the wiki lists no heavy attack for it), cls (its class, when the page knows better) }], companion: { name, kind,
  // fitted } or null, operator, amp }.
  // Returns { known, list: [{ slot, name, melee, gun, primary, secondary, cls, thrown, heavy, slam, combo, crit,
  // status, reload, types, typesKnown, exalted, companion, archgun, fitted }], companion, operator, amp, archgun }.
  function describe(parts) {
    const p = parts || {}, W = global.PantheonWeapon || null, list = [];
    for (const it of p.items || []) {
      const w = it && it.weapon;
      if (!w) continue;
      const cat = String(w.productCategory || ''), slot = String(it.slot || '');
      // An exalted weapon is filed with the special items; one with no trigger swings.
      const melee = (W && W.isMelee ? W.isMelee(w) : cat === 'Melee' || cat === 'SpaceMelee') || (cat === 'SpecialItems' && !w.trigger);
      let cls = it.cls || '';
      // (An exalted weapon's class is not in the game data: left empty unless the page gives one.)
      if (!cls && cat !== 'SpecialItems' && W && W.weaponClass) { try { cls = W.weaponClass(w) || ''; } catch (e) { cls = ''; } }
      const r = it.result || null, types = {};
      if (r && r.perType) for (const k of Object.keys(r.perType)) if (Number(r.perType[k]) > 0) types[k] = Number(r.perType[k]);
      // (s53) What the weapon deals by itself, mods aside: read when its build could not be worked out.
      const innate = {}, TY = (W && W.TYPES) || [];
      (w.damagePerShot || []).forEach((v, i) => { if (Number(v) > 0 && TY[i]) innate[TY[i]] = Number(v); });
      const ground = melee && (cat === 'Melee' || cat === 'SpecialItems');
      list.push({
        slot: slot, name: String(it.name || w.name || ''), melee: melee, gun: !melee, cls: cls,
        primary: !melee && (cat === 'LongGuns' || slot === 'primary'), secondary: !melee && (cat === 'Pistols' || slot === 'secondary'),
        thrown: melee && /Glaive/i.test(cls + ' ' + String(w.uniqueName || '')),
        heavy: ground && Number(w.heavyAttackDamage) > 0 && !it.noHeavy, slam: ground && Number(w.slamRadialDamage) > 0, combo: melee && cat === 'Melee',
        crit: r && r.critChance != null ? Number(r.critChance) || 0 : Number(w.criticalChance) || 0,
        status: r && r.statusChance != null ? Number(r.statusChance) || 0 : Number(w.procChance) || 0,
        reload: !melee && Number(w.reloadTime) > 0, types: types, typesKnown: !!(r && r.perType), innate: innate,
        exalted: /^exalted|Exalted$/.test(slot) || cat === 'SpecialItems', companion: slot === 'companionWeapon' || slot === 'companionClaws' || cat === 'SentinelWeapons',
        archgun: cat === 'SpaceGuns', fitted: (it.fitted || []).filter(Boolean)
      });
    }
    const comp = p.companion ? { name: String(p.companion.name || ''), kind: String(p.companion.kind || ''), fitted: (p.companion.fitted || []).filter(Boolean) } : null;
    return { known: !!p.whole, list: list, companion: comp, operator: !!p.operator, amp: !!p.amp, archgun: list.some(x => x.archgun) };
  }

  // One trigger or receiver against the loadout. ctx.gear: describe()'s answer; ctx.self: the slot of the gear the
  // item sits on ('' or missing: it sits on the Warframe). The rule of needs.js stays: "not met" only when a source
  // was looked for and not found; a bench opened with no loadout (gear.known false) answers "cannot tell" unless
  // the gear it does know already meets the condition.
  function checkGear(cond, ctx, item) {
    const g = ctx && ctx.gear, name = (item && item.name) || 'This';
    if (!g) return { ok: null };
    const rule = GEAR_KEYS[cond.key] || {}, selfSlot = (ctx && ctx.self) || '';
    const self = selfSlot ? (g.list || []).find(x => x.slot === selfSlot) || null : null;
    // A companion's own weapon acts for the companion, not for you: it counts only for what is fitted on it.
    const mine = (g.list || []).filter(x => !x.companion || x.slot === selfSlot);
    const pool = self && rule.self ? [self] : mine;
    const kit = (ctx && ctx.abilities) || [];
    const damaging = () => kit.find(a => (a.stats || []).some(r => (r.damageTypes || []).length));
    const where = self && rule.self ? self.name : g.known ? 'this loadout' : 'what Pantheon can see here';
    let hit = null, lack = '';
    switch (cond.key) {
      case 'meleeKill': case 'meleeHit': case 'finisher': case 'forMelee': hit = pool.find(x => x.melee); lack = 'carries no melee weapon'; break;
      case 'combo': hit = pool.find(x => x.combo); lack = 'carries no melee weapon that builds a combo'; break;
      case 'heavyAttack': {
        hit = pool.find(x => x.heavy);
        const m = pool.find(x => x.melee);
        lack = m ? 'has no heavy attack: ' + m.name + ' has none' : 'carries no melee weapon';
        break;
      }
      case 'slam': hit = pool.find(x => x.slam); lack = 'carries no melee weapon with a slam attack'; break;
      case 'primaryKill': case 'forPrimary': hit = pool.find(x => x.primary && !(cond.noShotgun && x.cls === 'Shotgun')); lack = cond.noShotgun ? 'carries no primary weapon other than a shotgun' : 'carries no primary weapon'; break;
      case 'secondaryKill': case 'forSecondary': hit = pool.find(x => x.secondary); lack = 'carries no secondary weapon'; break;
      case 'pistolHeadshot': hit = pool.find(x => x.secondary); lack = 'carries no secondary weapon'; break;
      case 'forShotgun': hit = pool.find(x => x.cls === 'Shotgun'); lack = 'carries no shotgun'; break;
      case 'forSniper': hit = pool.find(x => x.cls === 'Sniper'); lack = 'carries no sniper rifle'; break;
      case 'forGuns': hit = pool.find(x => x.primary || x.secondary); lack = 'carries no primary or secondary weapon'; break;
      case 'headshot': hit = pool.find(x => x.gun || x.thrown); lack = self ? 'is not a gun or a thrown weapon' : 'carries no gun or thrown weapon'; break;
      case 'aim': hit = pool.find(x => x.gun); lack = self ? 'is not a gun' : 'carries no gun'; break;
      case 'reload': case 'forReload': hit = pool.find(x => x.reload); lack = self ? 'never reloads' : 'carries no weapon that reloads'; break;
      case 'crit': hit = pool.find(x => x.crit > 0); lack = self ? 'has no critical chance on this build' : 'carries no weapon with any critical chance'; break;
      case 'statusAny': hit = pool.find(x => x.status > 0); lack = self ? 'has no status chance on this build' : 'carries no weapon with any status chance'; break;
      case 'kill': case 'hit': hit = pool[0] || null; lack = 'carries no weapon'; break;
      case 'companion': return g.companion ? { ok: true, by: g.companion.name || 'your companion' } : g.known ? { ok: false, why: name + ' speaks of your companion, and this loadout has none.' } : { ok: null };
      default: return { ok: null };
    }
    if (hit) return { ok: true, by: hit.name };
    // Abilities kill, hit and inflict status too (not for a weapon's own mod: those words mean that weapon).
    if (!(self && rule.self) && (cond.key === 'kill' || cond.key === 'hit' || cond.key === 'statusAny')) { const ab = damaging(); if (ab) return { ok: true, by: ab.name }; }
    // An exalted gun's class is not in the game data: whether it counts as a primary, a pistol or a shotgun is not
    // known, so a class that is missing is "cannot tell" when one is carried.
    if (['primaryKill', 'forPrimary', 'secondaryKill', 'forSecondary', 'pistolHeadshot', 'forShotgun', 'forSniper', 'forGuns'].indexOf(cond.key) >= 0 && mine.some(x => x.exalted && x.gun)) return { ok: null };
    if (!g.known && !(self && rule.self)) return { ok: null };
    const what = cond.receiver ? name + ' gives its bonus to ' + rule.words.replace(/ to give its bonus to$/, '') : name + ' works on ' + rule.words;
    return { ok: false, why: what + ', and ' + where + ' ' + lack + '.' };
  }

  // Every condition of one item with its verdict, for the slot marks and for the list on the Loadout tab:
  // [{ key, words, verdict ('met' | 'notMet' | 'cannotTell'), by, why }]. ctx as for check(), with gear and self.
  function verdicts(item, ctx) {
    const out = [], c = ctx || {};
    const conds = needsOf(item).concat(conditionsOf(item, !c.self));
    for (const cond of conds) {
      const r = check(cond, c, item);
      out.push({ key: cond.key, words: cond.words || '', verdict: r.ok === true ? 'met' : r.ok === false ? 'notMet' : 'cannotTell', by: r.by || '', why: r.why || '' });
    }
    return out;
  }

  // The warnings for a set of slots. slots: [{ key (the page's slot key), item (a mod or arcane), weapon (optional: the
  // weapon context for this one item, when it differs), self (optional: the slot of the gear this one item sits on) }].
  // Returns { key: 'the warning's words' } for the slots whose item needs something this config was looked over for
  // and does not have.
  function audit(slots, ctx) {
    const out = {};
    for (const s of slots || []) {
      if (!s || !s.item) continue;
      let c = ctx;
      if (s.weapon !== undefined) c = Object.assign({}, c, { weapon: s.weapon });
      if (s.self !== undefined) c = Object.assign({}, c, { self: s.self });
      const lines = verdicts(s.item, c).filter(v => v.verdict === 'notMet').map(v => v.why);
      if (lines.length) out[s.key] = lines.join(' ');
    }
    return out;
  }

  // The one list of the Loadout tab (step 5): every fitted item that has a condition, with what meets it or would.
  // entries: [{ where (the gear's name: "Skana", "Rhino Prime"), item, ctx }]. Returns { met: [], notMet: [],
  // cannotTell: [], plain (how many fitted items carry no condition to check) }, each line { where, name, words, by, why }.
  function loadoutList(entries) {
    const out = { met: [], notMet: [], cannotTell: [], plain: 0 };
    for (const e of entries || []) {
      if (!e || !e.item) continue;
      const vs = verdicts(e.item, e.ctx);
      if (!vs.length) { out.plain++; continue; }
      for (const v of vs) out[v.verdict].push({ where: String(e.where || ''), name: String(e.item.name || ''), words: v.words, by: v.by, why: v.why });
    }
    return out;
  }

  // Step 8: what the things fitted on the loadout's weapons give the Warframe itself (the audit's "weapon arcanes
  // give nothing to the Warframe tab"): armour, energy a second, Overguard, shields restored. Read from the item's
  // words; `most` is the amount at full stacks. ctx: the Warframe's context with gear. Returns [{ from (the
  // weapon), name, what, value, stacks, most, unit, text, verdict, by, why }].
  const GIFTS = [
    { what: 'armour', rx: /\+([\d,]+) Armor\b/i, unit: '' },
    { what: 'energy a second', rx: /\+([\d.]+) Energy Regen\/s/i, unit: '' },
    { what: 'Overguard', rx: /Gain ([\d,.]+) Overguard/i, unit: '', words: true },
    { what: 'shields restored', rx: /restore \+?(\d+)% of max Shields/i, unit: '%' }
  ];
  function weaponGifts(ctx) {
    const c = ctx || {}, g = c.gear, out = [];
    if (!g) return out;
    for (const x of g.list || []) {
      if (x.companion) continue;
      for (const it of x.fitted || []) {
        const t = textOf(it);
        for (const gift of GIFTS) {
          const m = gift.rx.exec(t);
          if (!m) continue;
          const value = Number(String(m[1]).replace(/,/g, '')) || 0, st = /Stacks up to (\d+)x/i.exec(t), stacks = st ? Number(st[1]) : 1;
          const vs = verdicts(it, Object.assign({}, c, { self: x.slot, weapon: x.typesKnown ? { name: x.name, types: x.types, statusChance: x.status } : null }));
          const bad = vs.find(v => v.verdict === 'notMet'), unsure = vs.find(v => v.verdict === 'cannotTell'), good = vs.find(v => v.verdict === 'met');
          out.push({ from: x.name, name: String(it.name || ''), what: gift.what, value: value, stacks: stacks, most: gift.words ? null : Math.round(value * stacks * 100) / 100, unit: gift.unit, text: t.replace(/\s*\+1 Arcane Revive/g, ''),
            verdict: bad ? 'notMet' : unsure ? 'cannotTell' : 'met', by: good ? good.by : '', why: bad ? bad.why : '' });
        }
      }
    }
    return out;
  }

  // Step 7: what Pantheon makes of one mod's or arcane's words. { conditional, kinds: [{ key, words, kind ('gear':
  // checked against the loadout; 'need': one of the nine older checks; 'always': anyone can do it; 'squad': about
  // squadmates, out of scope) }], understood (false: the words hold a condition that fits no rule) }.
  function review(item) {
    const t = textOf(item), kinds = [];
    if (!t) return { conditional: false, kinds: kinds, understood: true };
    for (const n of needsOf(item)) kinds.push({ key: n.key, words: n.words || n.key, kind: 'need' });
    for (const c of conditionsOf(item, true)) kinds.push({ key: c.key, words: c.words, kind: 'gear' });
    for (const a of ALWAYS) if (a.rx.test(t)) kinds.push({ key: a.key, words: a.words, kind: 'always' });
    if (SQUAD.test(t)) kinds.push({ key: 'squad', words: 'squadmates', kind: 'squad' });
    const generic = GENERIC.test(t);
    return { conditional: generic || kinds.length > 0, kinds: kinds, understood: kinds.length > 0 || !generic };
  }
  // The same over a whole list of items: { total, plain, checked, always, squad, notUnderstood: [names] }.
  function reviewAll(items) {
    const out = { total: 0, plain: 0, checked: 0, always: 0, squad: 0, notUnderstood: [] }, seen = new Set();
    for (const it of items || []) {
      if (!it || !it.name || seen.has(it.name)) continue;
      const t = textOf(it);
      if (!t) continue;
      seen.add(it.name); out.total++;
      const r = review(it);
      if (!r.conditional) out.plain++;
      else if (!r.understood) out.notUnderstood.push(it.name);
      else if (r.kinds.some(k => k.kind === 'gear' || k.kind === 'need')) out.checked++;
      else if (r.kinds.some(k => k.kind === 'always')) out.always++;
      else out.squad++;
    }
    return out;
  }

  const api = { ELEMENTS, ANY_STATUS_FRAMES, WIKI_STATUS_FRAMES, INVISIBLE_ABILITIES, textOf, needsOf, check, audit, frameStatuses,
    TRIGGERS, RECEIVERS, ALWAYS, conditionsOf, describe, checkGear, verdicts, loadoutList, review, reviewAll, weaponGifts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonNeeds = api;
})(typeof window !== 'undefined' ? window : globalThis);
