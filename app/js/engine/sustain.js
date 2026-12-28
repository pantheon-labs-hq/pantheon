// Pantheon engine: the energy and sustain sweep (plan 20 step 2c, session s41). Pure functions, no file or network access.
//
// Every source of energy, health, shields and Overguard, each with what sets it off (its trigger) and what it gives,
// so a build can count the ones it meets (docs/planning/20b-warframe-measures.md, section 2 "Energy and uptime"):
//   read(text, meta)          DE's own text of a mod, arcane or Focus way (levelStats), or a passive's wiki text
//   fromAbility(ability)      an ability's rows in the wiki table (app/data/wiki/abilities.json) and its categories
//   SHARDS, INVIGORATIONS     the Archon shards and invigorations that give sustain (WARFRAME Wiki, read 2026-11-25)
//   sweep(files, table, opts) all of them at once: { entries, unsettled, checked }; an unsettled entry the hand-written
//                             kit list (sustain-kit.js, PantheonSustainKit, each checked on the wiki) covers is replaced
//                             by the kit's entries, or moved to `checked` when the wiki shows it restores nothing
//   kitTriggers(...)          the triggers a Warframe's kit (with its Helminth ability, exalted weapons and any weapons
//                             given) meets
//   forBuild(entries, met)    the entries a build counts, each with why
// An entry: { id, name, kind (mod, aura, arcane, focus, ability, passive, helminth, shard, invigoration, augment),
//   frame, gives: [{ resource (energy, health, shield, overguard, orb), amount, unit, orb }], trigger: { key, detail,
//   general }, chance, cooldown, duration, stacks, scope (self, squad, allies), settled, why (when not settled), text }.
// Units: 'flat' (once per trigger), 'per-second' (while it lasts), 'percent-max' (% of the maximum), 'percent' (% of
// something the text names, such as a pickup or damage taken), 'convert' (a share of damage or energy turned into the
// resource), 'orb-chance' (chance an orb drops), 'free-cast' (casts that cost no energy).
// "Settled" means the reader found what it gives, how much and when. Anything else goes on the list for the owner.
'use strict';

(function (global) {
  // (s54) Tau's combinations (Bind, Marrow, Rend) join the list from engine/damage.js, so text that names them is read.
  // (normalise, 2026-12-19) The list is engine/damage.js's: every named type, and True.
  const STATUS = global.PantheonDamage.NAMED.concat(['True']);
  const STATUS_RE = '(' + STATUS.join('|') + ')';

  // Triggers. `general` ones happen in any mission whatever the build (kills, pickups, being hit): they always count,
  // and how often is step 2d's question. The others need something in the build: a status the kit or a weapon
  // inflicts, an exalted weapon, a channelled ability, melee, headshots, Operator use.
  const TRIGGERS = [
    // [key, regex, general, detail from match]
    ['status-ability', new RegExp(STATUS_RE + ' Status Effects?[^.]*\\b(by|from) Abilities', 'i'), false, 1],
    ['ability-damage', new RegExp('(?:Abilities that (?:deal|inflict)(?: an?)? ' + STATUS_RE + '|by ' + STATUS_RE + ' Abilities|' + STATUS_RE + ' Abilities)', 'i'), false, 0],
    ['weapon-status', /On Weapon Impact Status|On Weapon (\w+) Status/i, false, 0],
    ['status-melee', new RegExp('On Melee ' + STATUS_RE + ' Status', 'i'), false, 1],
    ['status-count', /per Status Type|for every \d+ Status effects|Status Effects? (?:inflicted|applied)/i, false, 0],
    ['energy-pickup', /On Energy Pickup|Energy pickups?|Energy Orbs? (?:grant|give|restore)|Energy Orbs? collected|Shoot Energy Orbs/i, true, 0],
    ['health-pickup', /On Health Pickup|Health pickups?|Health Orbs? (?:grant|give|restore)|Shoot Health Orbs/i, true, 0],
    ['headshot-kill', /Headshot Kill|Weak Point Kill/i, false, 0],
    ['heavy-kill', /Heavy Attack Kill|Heavy Attack kills/i, false, 0],
    ['heavy-attack', /Heavy Attack|on Heavy/i, false, 0],
    ['melee-kill', /Melee Kills?|On Melee Kill/i, false, 0],
    ['melee-hit', /\bMelee\b.*\bhit|Life Steal|each hit per stack/i, false, 0],
    ['channelled', /channel(?:l)?ed abilit/i, false, 0],
    ['exalted', /exalted weapon/i, false, 0],
    ['operator', /Void Sling|Void Mode|Void Blast|Transference|While An Operator|Operator Ability|Operator|Amp\b/i, false, 0],
    ['mercy', /Mercy/i, false, 0],
    ['reload', /Reload/i, false, 0],
    ['companion', /Compan|Sentinel|Kubrow|Kavat/i, false, 0],
    ['energy-spent', /Energy (?:spent|used)|each Energy point spent|expend \d+ energy|Energy spent on abilities/i, false, 0],
    ['cast', /On Ability Cast|on cast|when using an Ability|casting/i, false, 0],
    ['shield-break', /Shield Break|shields? (?:are|is) depleted|after they have been deactivated|when it runs out|Shield Gate/i, true, 0],
    ['lethal', /Lethal Damage|fatal damage/i, true, 0],
    ['low-health', /Low Health|Health (?:falls|drops) below|Less than \d+ Health/i, true, 0],
    ['energy-depleted', /Energy Depleted/i, true, 0],
    ['health-damaged', /Damage on Health|On Health Damaged/i, true, 0],
    ['shield-damaged', /On Shield Damaged|shield struck/i, true, 0],
    ['damaged', /On Damaged|taking damage|whenever damaged|Damage taken/i, true, 0],
    ['crit', /On Critical Hit/i, true, 0],
    ['kill', /On Kill|\bkill(?:s|ed|ing)?\b|on death|\bdie\b|eliminated|Slain/i, true, 0],
    ['revive', /reviv/i, true, 0],
    ['spawn', /on Spawn/i, true, 0]
  ];
  function triggerOf(text) {
    const t = String(text || '');
    for (const [key, re, general, g] of TRIGGERS) {
      const m = re.exec(t);
      if (!m) continue;
      let detail = null;
      if (key === 'ability-damage') detail = m[1] || m[2] || m[3] || null;
      else if (key === 'status-ability' || key === 'status-melee') detail = m[1];
      else if (key === 'weapon-status') detail = m[1] || 'Impact';
      return { key, detail: detail ? detail[0].toUpperCase() + detail.slice(1).toLowerCase() : null, general };
    }
    return { key: 'always', detail: null, general: true };
  }

  const NUM = '(\\d+(?:,\\d{3})*(?:\\.\\d+)?)';
  const n = s => Number(String(s).replace(/,/g, ''));
  // What a text gives: [{ resource, amount, unit, orb }]. Capacity (+100% Health) is not sustain (frame-stats.js has it).
  function givesOf(text) {
    // Distances and radii are not amounts ("within 30m", "in a 10m radius").
    const t = String(text || '').replace(/\s+/g, ' ').replace(/\b(\d+(?:\.\d+)?)\s*m\b(?! ?(?:Health|Energy|Shield))/g, 'X metres');
    const out = [];
    const push = (resource, amount, unit, extra) => out.push(Object.assign({ resource, amount: amount == null ? null : amount, unit }, extra || {}));
    let m;
    // Orbs dropped.
    const orbRe = new RegExp('(?:' + NUM + '%\\s*chance (?:for enemies )?to drop|drop(?:s|ping)?)\\s+(?:an?|\\d+)?\\s*(Universal|Energy|Health) Orbs?', 'gi');
    while ((m = orbRe.exec(t))) push('orb', m[1] != null ? n(m[1]) : null, 'orb-chance', { orb: m[2].toLowerCase() });
    if ((m = /(\d+(?:\.\d+)?)% chance to drop an? (Energy|Health|Universal) Orb/i.exec(t)) && !out.length) push('orb', n(m[1]), 'orb-chance', { orb: m[2].toLowerCase() });
    if ((m = new RegExp(NUM + '% (Health|Energy) Orb Drop Chance', 'i').exec(t))) push('orb', n(m[1]), 'orb-chance', { orb: m[2].toLowerCase() });
    // Conversions: "Convert +40% of Damage on Health to Energy", "converts 150% of Energy spent to Shields".
    if ((m = new RegExp('Convert(?:s)?\\s+\\+?' + NUM + '%\\s+of\\s+([\\w ]+?)\\s+(?:in)?to\\s+(Energy|Shields?|Health|Overshields|Overguard)', 'i').exec(t))) push(resOf(m[3]), n(m[1]), 'convert', { from: m[2].trim() });
    else if ((m = new RegExp(NUM + '% (?:of )?Energy (?:spent|used)[^.]*?(?:converted |)to (Shields?|Health|Overguard)', 'i').exec(t))) push(resOf(m[2]), n(m[1]), 'convert', { from: 'Energy spent' });
    else if ((m = /Excess Energy replenishes Shields by (\d+)%/i.exec(t))) push('shield', n(m[1]), 'convert', { from: 'excess Energy' });
    else if ((m = /Converts up to (\d+) Energy to Overshields/i.exec(t))) push('shield', n(m[1]), 'flat', { from: 'Energy' });
    else if ((m = new RegExp('Heal(?:s)? yourself[^.]*?' + NUM + ' Health for each Energy point spent', 'i').exec(t))) push('health', n(m[1]), 'convert', { from: 'Energy spent (per point)' });
    else if ((m = new RegExp('converting ' + NUM + ' Damage into Shields', 'i').exec(t))) push('shield', n(m[1]), 'flat');
    else if ((m = /Converts? (\d+)% of Damage dealt into Shields/i.exec(t))) push('shield', n(m[1]), 'convert', { from: 'damage dealt' });
    else if ((m = /healed for \+?(\d+)% (?:Companion )?Damage dealt/i.exec(t))) push('health', n(m[1]), 'convert', { from: 'companion damage dealt' });
    // Pickups that give the other resource: "Health pickups give +110% Energy. Energy pickups give +110% Health."
    const pick = /(Health|Energy) pickups give \+?(\d+)% (Energy|Health)/gi;
    while ((m = pick.exec(t))) push(resOf(m[3]), n(m[2]), 'percent', { from: m[1] + ' pickup' });
    if ((m = /Energy pickups grant (\d+)% additional Energy/i.exec(t))) push('energy', n(m[1]), 'percent', { from: 'Energy pickup' });
    if ((m = /(?:Shoot|obtain) (Health|Energy) Orbs[^.]*?\+?(\d+)% extra effect/i.exec(t))) push(resOf(m[1]), n(m[2]), 'percent', { from: m[1] + ' Orb' });
    if ((m = /Increase Energy Regeneration by (\d+)%/i.exec(t))) push('energy', n(m[1]), 'percent', { from: 'energy regeneration', rate: true });
    if ((m = /Boosts owner's shield by (\d+)%/i.exec(t))) push('shield', n(m[1]), 'percent-max');
    if (/Health Orbs restore (\d+) more health/i.test(t)) push('health', n(/Health Orbs restore (\d+)/i.exec(t)[1]), 'flat', { from: 'Health Orb' });
    // Regeneration a second.
    const regen = new RegExp('\\+?' + NUM + '(%?)\\s*(Energy|Health|Shield)\\s*(?:Regen(?:eration)?|Rate)(?:\\/s)?', 'gi');
    while ((m = regen.exec(t))) {
      if (/Recharge|Delay/i.test(t.slice(m.index + m[0].length, m.index + m[0].length + 10))) continue;
      push(resOf(m[3]), n(m[1]), m[2] ? 'percent-max' : 'per-second', { rate: true });
    }
    if ((m = new RegExp('(?:Restores?|restore|heal(?:s|ed|ing)?|regenerates?|recover|gain|grants?)\\s+(?:\\w+ )*?\\+?' + NUM + '(%?)\\s*(Health|HP|Shields?|Energy)?\\s*(?:\\/s|per second|\\/sec)', 'i').exec(t))) push(resOf(m[3] || 'Health'), n(m[1]), m[2] ? 'percent-max' : 'per-second', { rate: true });
    else if ((m = new RegExp('heals? (?:\\w+ )*?(?:for |by )?' + NUM + '\\s*(?:to ' + NUM + '\\s*)?(?:Health\\b|HP\\b)?', 'i').exec(t)) && !out.some(g => g.resource === 'health')) push('health', n(m[1]), /%/.test(t.slice(m.index, m.index + m[0].length + 2)) ? 'percent-max' : 'flat');
    // Flat or percentage restores.
    const restore = new RegExp('(?:restor(?:e|es|ed|ing)|replenish(?:es)?|recover|heal(?:s|ed)? (?:by|for)|regain|gain|grants?|stolen|steals?|refill)\\s+(?:up to |an additional |additional |\\+)?' + NUM + '(%?)\\s*(?:of (?:your |their |its )?(?:max(?:imum)? )?)?(Energy|Health|HP|Shields?|Overguard|Overshields)(?!\\s*(?:\\/s|per second|\\/sec|Regen|Rate|Max|Efficiency|as\\b))', 'gi');
    while ((m = restore.exec(t))) push(resOf(m[3]), n(m[1]), m[2] ? 'percent-max' : 'flat');
    const plus = new RegExp('\\+' + NUM + '\\s+(Energy|Overguard|Health per hit)(?!\\s*(?:Max|Regen|Rate|Efficiency))', 'gi');
    while ((m = plus.exec(t))) if (!out.some(g => g.resource === resOf(m[2]) && g.amount === n(m[1]))) push(resOf(m[2]), n(m[1]), 'flat');
    if ((m = new RegExp(NUM + '\\s*(Shields?|Health|Overguard|Energy) (?:restored|per kill|granted)', 'i').exec(t)) && !out.some(g => g.resource === resOf(m[2]))) push(resOf(m[2]), n(m[1]), 'flat');
    if ((m = /restore all Shields|replenishing both of their shields by (\d+)%/i.exec(t))) push('shield', m[1] ? n(m[1]) : 100, 'percent-max');
    if ((m = /(\d+)% (?:Life Steal|lifesteal)/i.exec(t))) push('health', n(m[1]), 'convert', { from: 'damage dealt' });
    if ((m = /(?:next|Abilities)[^.]*(?:will not cost|cost no|costs no|without (?:using|expending)) Energy/i.exec(t))) push('energy', null, 'free-cast');
    // Max Health or Overguard while something holds (Arcane Blessing +24 x 50, Arcane Intention): counted as health gained.
    if ((m = new RegExp('\\+' + NUM + ' Max Health', 'i').exec(t)) && /Pickup|per active|Stacks/i.test(t)) push('health', n(m[1]), 'flat', { capacity: true });
    return out.filter((g, i, all) => all.findIndex(x => x.resource === g.resource && x.amount === g.amount && x.unit === g.unit) === i);
  }
  function resOf(word) {
    const w = String(word || '').toLowerCase();
    if (/energy/.test(w)) return 'energy';
    if (/overguard/.test(w)) return 'overguard';
    if (/overshield|shield|sp/.test(w)) return 'shield';
    return 'health';
  }
  function chanceOf(t) { const m = /(\d+(?:\.\d+)?)% chance/i.exec(t); return m && !/drop/i.test(t.slice(m.index, m.index + m[0].length + 12)) ? n(m[1]) : null; }
  function numberAfter(re, t) { const m = re.exec(t); return m ? n(m[1]) : null; }
  function scopeOf(t) {
    if (/\bSquadmates\b/i.test(t) && !/yourself|you and|self and/i.test(t)) return 'allies';
    if (/Squad|allies|Allies/.test(t)) return 'squad';
    return 'self';
  }

  // DE's text (or a passive's) -> entries. meta: { id, name, kind, frame }. One text may hold several statements
  // (levelStats lines); a trigger header ("On Kill:") applies to the lines after it.
  function read(text, meta) {
    const m = meta || {};
    const lines = [].concat(text || []).map(x => String(x || '').replace(/<[^>]+>/g, '').replace(/\r/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1'));   // (s57) "1,200" is one number
    const joined = lines.join('\n');
    // Capacity alone ("+100% Health"), recharge rate alone and Arcane Revive lines are not sustain sources.
    const statements = [];
    for (const line of lines) {
      let header = '';
      for (const part of line.split('\n')) {
        if (/^\s*(On |While |When |At |WHILE )[^:]*:\s*$/i.test(part)) { header = part.trim(); continue; }
        if (/^\s*\+\d+ Arcane Revive\s*$/i.test(part) || !part.trim()) continue;
        statements.push({ s: (header ? header + ' ' : '') + part.trim(), block: line });
      }
    }
    const out = [];
    statements.forEach(({ s, block }, i) => {
      const gives = givesOf(s);
      if (!gives.length) return;
      // The text before the first "gives" is where the trigger sits; the whole statement is searched.
      let trigger = triggerOf(s);
      // An augment works through its ability, which the frame has whenever the augment fits.
      if (m.kind === 'augment' && trigger.key === 'always') trigger = { key: 'ability-active', detail: null, general: false };
      const e = {
        id: (m.kind || 'text') + ':' + (m.id || m.name || '') + ':' + i, name: m.name || '', kind: m.kind || 'text', frame: m.frame || null,
        // A cooldown often sits on a line of its own in the same block ("15s cooldown").
        gives, trigger, chance: chanceOf(s), cooldown: numberAfter(/(\d+(?:\.\d+)?)\s*s(?:ec)? cooldown/i, s) || numberAfter(/Cooldown:? (\d+(?:\.\d+)?)\s*s/i, s) || numberAfter(/(\d+(?:\.\d+)?)\s*s(?:ec)? cooldown/i, block) || numberAfter(/Cooldown:? (\d+(?:\.\d+)?)\s*s/i, block),
        duration: numberAfter(/for (\d+(?:\.\d+)?)\s*s(?:ec)?\b/i, s), stacks: numberAfter(/Stacks? (?:up to )?(\d+)x|up to (\d+)x|(\d+) Max Stacks/i, s),
        scope: scopeOf(s), text: s
      };
      const why = [];
      if (gives.some(g => g.amount == null && g.unit !== 'free-cast')) why.push('no amount found');
      if (trigger.key === 'always' && !gives.every(g => g.rate || g.unit === 'convert')) why.push('no trigger found for a one-off amount');
      if (gives.length > 2) why.push('several things in one line');
      if (/\b(if|unless|instead|but)\b/i.test(s)) why.push('has a condition the reader can\'t weigh');
      if (m.kind === 'passive') why.push('passive text from the wiki, read by words');
      e.settled = !why.length;
      if (why.length) e.why = why;
      out.push(e);
    });
    // A passive that speaks of energy, health, shields or Overguard but gives no amount the reader can find is still
    // listed, for the hand-written kit list (plan 20 section 10, item 6).
    if (m.kind === 'passive' && !out.length && /energy|heal|health|shields?\b|overguard|\borbs?\b/i.test(joined)) {
      const res = /energy/i.test(joined) ? 'energy' : /overguard/i.test(joined) ? 'overguard' : /shield/i.test(joined) ? 'shield' : 'health';
      out.push({ id: 'passive:' + (m.id || m.name || ''), name: m.name || '', kind: 'passive', frame: m.frame || null, gives: [{ resource: res, amount: null, unit: null }],
        trigger: triggerOf(joined), chance: null, cooldown: null, duration: null, stacks: null, scope: scopeOf(joined), settled: false,
        why: ['passive mentions ' + res + ' but the reader found no amount: check by hand'], text: joined.replace(/\s+/g, ' ').trim() });
    }
    return out;
  }

  // ---- Abilities, passives and Helminth from the wiki table ----
  // Row labels that are sustain for the caster or the squad, and those that only look like it (object health, damage
  // from enemy health, strips).
  // Object and summon health (Molt's decoy, Effigy, Rumblers), capacity bonuses (2a and 2b), damage conversions, strips,
  // armour and the rows that are a range, a time or a cap.
  const NOT_SUSTAIN = /enemy|enemies'? (?:max )?health|base health|health pool|health cap|health multiplier|as (?:Corrosive|True|Blast)|damage to Overguard|against Overguard|cap\b|strip|reduction|removal|threshold|cost(?! refund)|discount|orb (?:limit|travel|lifespan|speed)|^max |thrall|health damage|durability|Rubble|Maggot|Rumbler|Demon|ring segment|max orbs|orb hit|wakeup|decay|bonus|done as|from launched|drain to health conversion$|^(?:decoy )?health$|decoy|max health$|armou?r|Heart|deducted|absorb|damage conversion(?! rate of health)|recorded damage|ammo|radius|range\b|duration|timer|time\b|cooldown|interval(?!.*orb)/i;
  const SUSTAIN_ROW = /heal|restor|regen|refund|lifesteal|life steal|per kill|energy back|energy convert|energy multiplier|conversion|orb drop chance|orb chance|health orb|energy orb|\borbs?\b|overguard|shields? (?:per|restored|granted)|energy regen|steal/i;
  function fromAbility(ability, opts) {
    const a = ability || {}, o = opts || {};
    const out = [];
    const cats = a.categories || [];
    const kind = o.helminth ? 'helminth' : a.frame === 'Helminth' ? 'helminth' : 'ability';
    const rowFor = s => (s.label || s.text || '');
    (a.stats || []).forEach((s, i) => {
      const label = rowFor(s);
      if (!label || s.field === 'energy' || NOT_SUSTAIN.test(label) || /drain(?!.*restor)/i.test(label) || !SUSTAIN_ROW.test(label)) return;
      const unitText = String(s.unit || '');
      if (/^(m|s)$/.test(unitText.trim())) return;
      const v = Array.isArray(s.values) && s.values.length ? s.values[s.values.length - 1] : (s.max != null ? s.max : s.min);
      const orbRow = /\borbs?\b/i.test(label);
      const orbRestore = orbRow && /restore/i.test(label);   // what an orb the ability makes gives (Dispensary, Transmutation Probe)
      const resource = orbRow && !orbRestore ? 'orb' : /energy|EP\b/i.test(label + ' ' + unitText) && !/health|shield/i.test(label) ? 'energy' : /overguard/i.test(label) && !/shield/i.test(label) ? 'overguard' : /shield|\bSP\b/i.test(label + ' ' + unitText) && !/health/i.test(label) ? 'shield' : 'health';
      const unit = orbRow && !orbRestore ? 'orb-chance' : /per second|\/s|regen|per sec/i.test(label + ' ' + unitText) ? 'per-second' : /%/.test(unitText) ? (/conversion|lifesteal|life steal|convert/i.test(label) ? 'convert' : 'percent-max') : /multiplier/i.test(label) || unitText === 'x' ? 'multiplier' : 'flat';
      const g = { resource, amount: v == null ? null : Number(v), unit };
      if (resource === 'orb') g.orb = /energy/i.test(label) ? 'energy' : /universal/i.test(label) ? 'universal' : 'health';
      const gives = [g];
      // A Universal Orb gives health and energy (Transmutation Probe's "/EP Small Universal Orb restore = 25HP").
      if (orbRestore && /universal/i.test(label)) { g.resource = 'health'; gives.push(Object.assign({}, g, { resource: 'energy' })); }
      // One row for two resources: "shield/health restoration", "Health/Shield Restore", "shields and health restored".
      if (resource === 'health' && /shield|\bSP\b/i.test(label) && /health|HP/i.test(label)) gives.push(Object.assign({}, g, { resource: 'shield' }));
      if (resource === 'overguard' || (/overguard/i.test(label) && /shield/i.test(label))) { if (/shield/i.test(label) && resource !== 'shield') gives.push(Object.assign({}, g, { resource: 'shield' })); if (resource !== 'overguard') gives.push(Object.assign({}, g, { resource: 'overguard' })); }
      const trig = /per kill|on kill|finisher kill|on death/i.test(label) ? { key: 'kill', detail: 'with this ability', general: false }
        : /per enemy|per hit|dagger hit|struck|per target/i.test(label) ? { key: 'ability-hit', detail: null, general: false }
        : /on cast|initial/i.test(label) ? { key: 'cast', detail: null, general: false }
        : /lethal/i.test(label) ? { key: 'lethal', detail: null, general: true }
        : /pickup/i.test(label) || orbRestore ? { key: 'pickup', detail: null, general: true }
        : { key: 'ability-active', detail: null, general: false };
      const why = [];
      if (g.amount == null) why.push('no amount in the wiki table');
      if (/ or /.test(label)) why.push('the row is one thing or the other');
      if (g.unit === 'multiplier') why.push('a multiplier on another number');
      out.push({ id: kind + ':' + (a.id || o.name || '') + ':' + i, name: o.name || a.name || '', kind, frame: a.frame || null, gives, trigger: trig, chance: null,
        cooldown: null, duration: null, stacks: null, scope: /all(y|ies)|squad/i.test(label + ' ' + (a.description || '')) ? 'squad' : 'self',
        settled: !why.length, why: why.length ? why : undefined, text: label + ' = ' + (Array.isArray(s.values) ? s.values.join(' / ') : v) + (s.unit || '') });
    });
    // The wiki's own categories say an ability heals, restores shields or gives energy: when no row says how much,
    // the entry is kept for the owner to check.
    const catGives = [['Healing', 'health'], ['Shield Restoration', 'shield'], ['Energy Restoration', 'energy']];
    for (const [cat, resource] of catGives) {
      if (!cats.includes(cat) || out.some(e => e.gives.some(g => g.resource === resource || (g.resource === 'orb' && (g.orb === resource || g.orb === 'universal'))))) continue;
      out.push({ id: kind + ':' + (a.id || o.name || '') + ':cat:' + resource, name: o.name || a.name || '', kind, frame: a.frame || null,
        gives: [{ resource, amount: null, unit: null }], trigger: { key: 'ability-active', detail: null, general: false }, chance: null, cooldown: null, duration: null, stacks: null,
        scope: 'self', settled: false, why: ['the wiki lists it under ' + cat + ' but its table has no row with the amount'], text: (a.description || '').slice(0, 200) });
    }
    return out;
  }

  // Archon shards (wiki "Archon Shard"): Azure +5 health a second (Tauforged +7.5); Topaz +5 shields per Blast kill and up
  // to +300 health from Blast kills; Emerald +2 health per Toxin status tick; Violet pickups give 20% of the other
  // resource. Invigorations (wiki "Helminth"): +25 health a second, +2 energy a second.
  const SHARDS = [
    { name: 'Azure Archon Shard (health regeneration)', colour: 'Azure', stat: /regen/i, gives: [{ resource: 'health', amount: 5, unit: 'per-second', rate: true }], trigger: { key: 'always', detail: null, general: true }, text: '+5 (+7.5) Health/s Regenerated' },
    { name: 'Topaz Archon Shard (shields on Blast kill)', colour: 'Topaz', stat: /shield|blast proc/i, gives: [{ resource: 'shield', amount: 5, unit: 'flat' }], trigger: { key: 'kill-status', detail: 'Blast', general: false }, text: 'Regenerate +5 (+7.5) Shield when you kill an enemy with Blast Damage' },
    { name: 'Topaz Archon Shard (health on Blast kill)', colour: 'Topaz', stat: /health|hp ?boost/i, tauforged: 2, gives: [{ resource: 'health', amount: 1, unit: 'flat', capacity: true }], trigger: { key: 'kill-status', detail: 'Blast', general: false }, stacks: 300, text: 'Gain 1 (2) Max Health per enemy killed with Blast Damage. Max 300 (450) Health.' },
    { name: 'Emerald Archon Shard (heal on Toxin)', colour: 'Emerald', stat: /heal/i, gives: [{ resource: 'health', amount: 2, unit: 'flat' }], trigger: { key: 'status', detail: 'Toxin', general: false }, text: 'Recover +2 (+3) Health each time enemies are damaged by a Toxin Status Effect' },
    { name: 'Violet Archon Shard (pickups)', colour: 'Violet', stat: /pickup|equilibrium/i, gives: [{ resource: 'energy', amount: 20, unit: 'percent', from: 'Health pickup' }, { resource: 'health', amount: 20, unit: 'percent', from: 'Energy pickup' }], trigger: { key: 'pickup', detail: null, general: true }, text: 'Health pickups give +20% (+30%) Energy. Energy pickups give +20% (+30%) Health.' }
  ].map((s, i) => Object.assign({ id: 'shard:' + i, kind: 'shard', frame: null, chance: null, cooldown: null, duration: null, stacks: null, scope: 'self', settled: true, tauforged: 1.5 }, s));
  // An Archon shard entry as a build's shards give it, or null when none does. A colour has several buffs, so the shard's
  // own buff decides (Pantheon's name for it, or the game's as older saved builds hold it); a shard whose buff isn't
  // known counts by its colour. Each shard adds its own amount, a tauforged one more (`tauforged`).
  function shardEntry(e, shards) {
    const fits = (shards || []).filter(s => s && s.colour === e.colour && (!s.stat || e.stat.test(s.stat)));
    if (!fits.length) return null;
    const times = fits.reduce((t, s) => t + (s.tauforged ? e.tauforged : 1), 0);
    return times === 1 ? e : Object.assign({}, e, { gives: e.gives.map(g => Object.assign({}, g, { amount: g.amount * times })) });
  }
  const INVIGORATIONS = [
    { name: 'Helminth invigoration: +25 Health Regen/s', gives: [{ resource: 'health', amount: 25, unit: 'per-second', rate: true }], text: '+25 Health Regen/s' },
    { name: 'Helminth invigoration: +2 Energy Regen/s', gives: [{ resource: 'energy', amount: 2, unit: 'per-second', rate: true }], text: '+2 Energy Regen' }
  ].map((s, i) => Object.assign({ id: 'invigoration:' + i, kind: 'invigoration', frame: null, trigger: { key: 'always', detail: null, general: true }, chance: null, cooldown: null, duration: null, stacks: null, scope: 'self', settled: true }, s));

  // ---- The whole sweep ----
  // files: DE's export files { ExportUpgrades, ExportRelicArcane } (ExportFocusUpgrades sits inside ExportUpgrades);
  // table: the wiki ability table. Mods for Archwings, Necramechs, K-Drives, companions' own stats and the Operator's
  // Amp energy are left out (not a Warframe's sustain); companion mods that heal or feed the Warframe stay.
  function sweep(files, table, opts) {
    const f = files || {}, entries = [], o = opts || {};
    const up = (f.ExportUpgrades && f.ExportUpgrades.ExportUpgrades) || [];
    const focus = (f.ExportUpgrades && f.ExportUpgrades.ExportFocusUpgrades) || [];
    const arc = (f.ExportRelicArcane && f.ExportRelicArcane.ExportRelicArcane) || [];
    const seenText = new Set();
    const lastStats = e => (Array.isArray(e.levelStats) && e.levelStats.length ? e.levelStats[e.levelStats.length - 1].stats : null);
    const skipCompat = /Necramech|Archwing|K-Drive|Odonata/i;
    for (const e of up) {
      const stats = lastStats(e);
      if (!stats || !e.name || /\/(Beginner|Intermediate|Expert)\//.test(e.uniqueName || '') || /\/PvPMods\//i.test(e.uniqueName || '')) continue;
      if (skipCompat.test(e.compatName || '') || e.compatName === 'ANY') continue;
      const key = e.name + '|' + JSON.stringify(stats);
      if (seenText.has(key)) continue; seenText.add(key);
      const augment = /Augment:/.test([].concat(stats).join(' '));
      const kind = augment ? 'augment' : e.type === 'AURA' ? 'aura' : 'mod';
      const frame = augment && e.compatName && e.compatName !== 'WARFRAME' ? e.compatName : null;
      for (const x of read(stats, { id: e.uniqueName, name: e.name, kind, frame })) {
        // Companion mods only when they feed the Warframe ("Warframe healed", "the player", "its owner", "your") or
        // drop orbs; what they do is set off by the companion.
        if (/SENTINEL|KUBROW|KAVAT|HELMINTH CHARGER/.test(e.type || '')) {
          if (!/Warframe|owner|player|your |you /i.test(x.text) && !x.gives.some(g => g.resource === 'orb')) continue;
          if (x.trigger.key === 'always') x.trigger = { key: 'companion', detail: null, general: false };
        }
        if (/Operator|Amp Energy/i.test(x.text) && !/Warframe/i.test(x.text)) continue;
        // A weapon mod is only counted when its weapon is in the build, so hitting with it is a given.
        if (/PRIMARY|SECONDARY|MELEE/.test(e.type || '') && x.trigger.key === 'always' && /hit|Alternate Fire|Damage dealt/i.test(x.text)) x.trigger = { key: 'weapon-hit', detail: e.compatName || null, general: true };
        x.compat = e.compatName || null; x.modType = e.type || null;
        entries.push(x);
      }
    }
    for (const e of arc) {
      const stats = lastStats(e);
      if (!stats || !e.name || e.relicRewards) continue;
      for (const x of read(stats, { id: e.uniqueName, name: e.name, kind: 'arcane' })) entries.push(x);
    }
    for (const e of focus) {
      const stats = lastStats(e);
      if (!stats || !e.name) continue;
      for (const x of read(stats, { id: e.uniqueName, name: e.name, kind: 'focus' })) {
        // Operator-only energy (Amp, Operator energy) is not the Warframe's.
        if (/Operator Energy|Amps?\b|Operator Health|Operator energy/i.test(x.text) && !/Warframe|allies|Allies/i.test(x.text)) continue;
        // A Focus way works through the Operator (its abilities, Void Mode, Void Sling), except pickup bonuses and
        // passives that always run (Inner Might).
        if (!/pickup/.test(x.trigger.key) && !/^Inner Might$/i.test(e.name)) x.trigger = { key: 'operator', detail: null, general: false };
        entries.push(x);
      }
    }
    // (s57, the owner: "Fix the mod set gap") Mod set bonuses: one entry for each number of pieces fitted, read from the
    // set's own text for that count (ExportModSet stats: Augur's "40% Energy spent on abilities is converted to Shields" with
    // one piece up to 240% with six). A build counts the entry for the number of its pieces (forBuild, build.sets).
    const sets = (f.ExportUpgrades && f.ExportUpgrades.ExportModSet) || [];
    for (const set of sets) {
      const word = String(set.uniqueName || '').split('/').pop().replace(/SetMod$/, '');
      (set.stats || []).forEach((text, i) => {
        if (!text || /^Enhance mods in this set/i.test(text)) return;   // (Umbra, Sacrifice: their mods' own numbers grow)
        for (const x of read([text], { id: set.uniqueName + '#' + (i + 1), name: word + ' set bonus (' + (i + 1) + (i ? ' pieces' : ' piece') + ')', kind: 'set' })) {
          x.set = set.uniqueName; x.pieces = i + 1;
          entries.push(x);
        }
      });
    }
    const A = (table && table.abilities) || {}, F = (table && table.frames) || {};
    for (const [name, a] of Object.entries(A)) {
      if (a.frame === 'Railjack' || a.school || /^(Operator|Drifter|Kaithe)$/.test(a.frame || '')) continue;
      for (const x of fromAbility(Object.assign({ name }, a), { name })) entries.push(x);
    }
    for (const [name, fr] of Object.entries(F)) {
      if (!fr.passive || (fr.type && !/Warframe/i.test(fr.type))) continue;
      for (const x of read([fr.passive], { id: fr.id || name, name: name + ' passive', kind: 'passive', frame: name })) entries.push(x);
    }
    entries.push(...SHARDS, ...INVIGORATIONS);
    const r = applyKit(entries, o.kit || global.PantheonSustainKit || []);
    return { entries: r.entries, unsettled: r.entries.filter(e => !e.settled), checked: r.checked };
  }

  // ---- The hand-written kit list (sustain-kit.js) ----
  // Whether a kit item covers an unsettled entry: same kind, the same name (or, for a passive, the same frame with its
  // Prime), and, when the item names one, a resource the entry gives.
  function kitMatches(item, e) {
    const m = (item && item.match) || {};
    if (m.kind !== e.kind) return false;
    if (m.frame && ![].concat(m.frame).includes(String(e.frame || '').replace(/ Prime$/, ''))) return false;
    if (m.name && ![].concat(m.name).includes(e.name)) return false;
    if (m.resource && !(e.gives || []).some(g => g.resource === m.resource || (g.resource === 'orb' && g.orb === m.resource))) return false;
    return !!(m.frame || m.name);
  }
  // Unsettled entries the kit covers are replaced by its entries (settled, marked kit), moved to `checked` (the wiki
  // shows they restore nothing), or kept unsettled with the wiki's facts as the reason (open).
  function applyKit(entries, kit) {
    const out = [], checked = [];
    for (const e of entries) {
      const item = e.settled ? null : (kit || []).find(k => kitMatches(k, e));
      if (!item) { out.push(e); continue; }
      if (item.none) { checked.push({ entry: e, why: item.none, page: item.page }); continue; }
      if (item.open) { out.push(Object.assign({}, e, { why: ['checked on the wiki (' + item.page + '): ' + item.open], page: item.page })); continue; }
      (item.entries || []).forEach((x, i) => out.push(Object.assign({ id: e.id + ':kit:' + i, name: e.name, kind: e.kind, frame: e.frame, chance: null, cooldown: null,
        duration: null, stacks: null, scope: 'self', settled: true, kit: true, page: item.page }, x)));
    }
    return { entries: out, checked };
  }

  // ---- What a build meets ----
  // The triggers a kit meets: { keys: Set, statuses: Set (status types its abilities, exalted weapons and the weapons
  // given inflict), why: { key: [reasons] } }. kit: { table, frame (name), helminth: { ability, slot } (optional),
  // weapons: [{ name, statuses: [types], melee, headshots }] (optional, step 3 links fill it) }.
  // (Performance pass, 2026-12-18) The answer depends only on the kit (the table, the frame, the Helminth ability, the
  // weapons and exalted statuses, the companion and Operator switches), never on the mods, yet a planner search asked it
  // again for every build it tried. Kept per ability table and kit; the answer is only read (meets, forBuild).
  const TRIGGERS_KEPT = typeof WeakMap === 'function' ? new WeakMap() : null;
  function kitTriggers(kit) {
    const k = kit || {}, t = k.table;
    if (!TRIGGERS_KEPT || !t || typeof t !== 'object') return kitTriggersOf(k);
    const h = k.helminth && k.helminth.ability ? k.helminth.ability + '@' + (Number(k.helminth.slot) || 1) : '';
    const id = JSON.stringify([k.frame || '', h, k.weapons || null, k.exaltedStatuses || null, !!k.companion, k.operator !== false]);
    let byKit = TRIGGERS_KEPT.get(t);
    if (!byKit) { byKit = new Map(); TRIGGERS_KEPT.set(t, byKit); }
    if (!byKit.has(id)) byKit.set(id, kitTriggersOf(k));
    return byKit.get(id);
  }
  function kitTriggersOf(kit) {
    const k = kit || {}, table = k.table || {}, A = table.abilities || {}, fr = (table.frames || {})[k.frame] || {};
    const keys = new Set(), statuses = new Set(), abilityStatuses = new Set(), why = {};
    const met = (key, reason) => { keys.add(key); (why[key] = why[key] || []).includes(reason) || why[key].push(reason); };
    for (const [key, , general] of TRIGGERS) if (general) met(key, 'happens in any mission');
    ['always', 'pickup', 'kill-ability'].forEach(x => met(x, x === 'kill-ability' ? '' : 'happens in any mission'));
    keys.delete('kill-ability'); delete why['kill-ability'];
    const names = (fr.abilities || []).slice();
    if (k.helminth && k.helminth.ability) { const s = Math.max(1, Math.min(4, Number(k.helminth.slot) || 1)) - 1; names[s] = k.helminth.ability; }
    for (const name of names) {
      const a = A[name];
      if (!a) continue;
      if (a.cost || (a.stats || []).some(s => s.field === 'energy')) { met('cast', name + ' costs energy'); met('energy-spent', name + ' costs energy'); }
      if (a.channelled) met('channelled', name + ' is channelled');
      for (const s of a.stats || []) {
        for (const t of s.damageTypes || []) {
          if (!STATUS.includes(t)) continue;
          abilityStatuses.add(t); statuses.add(t);
          if (s.scalesWith === 'strength' || /damage/i.test(s.label || '')) { met('ability-damage', name + ' deals ' + t); met('kill-ability', name + ' deals damage'); met('ability-hit', name + ' hits enemies'); }
        }
      }
      if ((a.exalted || []).length) {
        met('exalted', name + ' gives ' + a.exalted.join(', '));
        for (const wn of a.exalted) {
          const w = (table.weapons || {})[wn] || {};
          // An exalted weapon's damage is ability damage (it is how Universal Fallout counts it).
          for (const at of w.attacks || []) for (const [t, v] of Object.entries(at.damage || {})) if (v > 0 && STATUS.includes(t)) { statuses.add(t); abilityStatuses.add(t); met('weapon-status', wn + ' deals ' + t); met('ability-damage', wn + ' deals ' + t); }
          // Elements modded onto the exalted weapon (kit.exaltedStatuses: Radiation from Cold + Electricity mods...).
          for (const t of k.exaltedStatuses || []) if (STATUS.includes(t)) { statuses.add(t); abilityStatuses.add(t); met('ability-damage', wn + ' modded for ' + t); }
          if (/melee|blade|claws|talons|whip|staff|fists|lizzie/i.test(JSON.stringify(w.slot || w.type || wn))) { met('melee-kill', wn + ' is a melee weapon'); met('melee-hit', wn + ' is a melee weapon'); met('heavy-attack', wn + ' can heavy attack'); met('heavy-kill', wn + ' can heavy attack'); }
          else { met('headshot-kill', wn + ' can land headshots'); }
        }
      }
      if (/heal|restor/i.test(JSON.stringify(a.stats || []))) met('ability-heal', name + ' restores health');
    }
    for (const w of k.weapons || []) {
      for (const t of w.statuses || []) { statuses.add(t); met('weapon-status', w.name + ' deals ' + t); }
      if (w.melee) { met('melee-kill', w.name); met('melee-hit', w.name); met('heavy-attack', w.name); met('heavy-kill', w.name); }
      else met('headshot-kill', w.name);
      met('reload', w.name + ' reloads');
    }
    if (k.operator !== false) met('operator', 'Operator or Drifter use (switch off when not played)');
    if (k.companion) met('companion', 'a companion is equipped');
    met('mercy', 'Mercy kills on Steel Path and Eximus');
    return { keys, statuses, abilityStatuses, why };
  }

  // Whether one entry's trigger is met, and why. met: kitTriggers() output.
  function meets(entry, met, opts) {
    const t = entry.trigger || {}, o = opts || {};
    if (entry.kind === 'augment' && entry.frame && o.frame && entry.frame !== o.frame && !(o.helminthFrame && entry.frame === o.helminthFrame)) return { ok: false, why: 'augment for ' + entry.frame };
    if (entry.kind === 'passive' && entry.frame && o.frame && entry.frame !== o.frame) return { ok: false, why: entry.frame + '\'s passive' };
    if (entry.kind === 'ability' && entry.frame && o.frame && entry.frame !== o.frame && !(o.helminthAbility && entry.name === o.helminthAbility)) return { ok: false, why: entry.frame + '\'s ability' };
    // The kit's own abilities and the Helminth ability work whenever they are cast.
    if ((entry.kind === 'ability' || entry.kind === 'helminth') && !t.general) return { ok: true, why: 'its own ability' };
    if (t.general) return { ok: true, why: 'happens in any mission' };
    if (t.key === 'status-ability' || t.key === 'ability-damage') return met.abilityStatuses.has(t.detail) ? { ok: true, why: 'the kit inflicts ' + t.detail } : { ok: false, why: 'needs abilities that inflict ' + t.detail };
    if (t.key === 'status' || t.key === 'kill-status' || t.key === 'status-melee') return met.statuses.has(t.detail) ? { ok: true, why: 'the build inflicts ' + t.detail } : { ok: false, why: 'needs ' + t.detail };
    if (met.keys.has(t.key)) return { ok: true, why: (met.why[t.key] || [])[0] || t.key };
    if (t.key === 'ability-active' || t.key === 'ability-hit' || t.key === 'cast') return { ok: true, why: 'its own ability' };
    if (t.key === 'status-count' || t.key === 'weapon-status') return met.statuses.size ? { ok: true, why: 'the build inflicts ' + [...met.statuses].join(', ') } : { ok: false, why: 'needs status effects' };
    return { ok: false, why: 'needs ' + t.key.replace(/-/g, ' ') };
  }

  // The entries a build counts: its mods, arcanes, aura, shards, invigoration, Focus way, its kit and passive, its
  // Helminth ability. build: { frame, mods: [names], arcanes: [names], shards: [{ colour }], invigorations: [names],
  // focus: [names], helminth: { ability, slot } }. Returns { counted: [{ entry, why }], notMet: [{ entry, why }] }.
  function forBuild(entries, met, build) {
    const b = build || {};
    const named = new Set([].concat(b.mods || [], b.arcanes || [], b.focus || []));
    const inv = new Set(b.invigorations || []);
    const table = b.table || {}, fr = (table.frames || {})[b.frame] || {};
    const kitNames = new Set(fr.abilities || []);
    const helminthAbility = b.helminth && b.helminth.ability;
    const helminthFrame = helminthAbility && (table.abilities || {})[helminthAbility] ? table.abilities[helminthAbility].frame : null;
    const counted = [], notMet = [];
    for (const each of entries || []) {
      let e = each, inBuild = false;
      if (e.kind === 'mod' || e.kind === 'aura' || e.kind === 'arcane' || e.kind === 'focus' || e.kind === 'augment') inBuild = named.has(e.name);
      else if (e.kind === 'shard') { const s = shardEntry(e, b.shards); if (s) { e = s; inBuild = true; } }
      else if (e.kind === 'invigoration') inBuild = [...inv].some(x => e.text === x || e.name.endsWith(x));
      else if (e.kind === 'passive') inBuild = e.frame === b.frame;
      else if (e.kind === 'ability' || e.kind === 'helminth') inBuild = (kitNames.has(e.name) && e.frame === b.frame) || e.name === helminthAbility;
      else if (e.kind === 'set') inBuild = !!(b.sets && Number(b.sets[e.set]) === e.pieces);
      if (!inBuild) continue;
      const r = meets(e, met, { frame: b.frame, helminthAbility, helminthFrame });
      (r.ok ? counted : notMet).push({ entry: e, why: r.why });
    }
    return { counted, notMet };
  }

  // ---- Words for people ----
  const RES_WORD = { energy: 'energy', health: 'health', shield: 'shields', overguard: 'Overguard', overshields: 'Overshields' };
  function giveText(g) {
    const r = g.resource === 'orb' ? (g.orb === 'universal' ? 'Universal Orb' : g.orb === 'mixed' ? 'Health and Energy Orbs' : (g.orb === 'energy' ? 'Energy' : 'Health') + ' Orb') : RES_WORD[g.resource];
    const extra = (g.count ? ' (' + g.count + ' orbs)' : '') + (g.upTo != null ? ', up to ' + g.upTo.toLocaleString(PantheonFormat.locale()) : '') + (g.overflow ? ', then ' + (RES_WORD[g.overflow] || g.overflow) : '');
    return baseGive(g, r) + extra;
  }
  function baseGive(g, r) {
    const a = g.amount == null ? '?' : String(g.amount);
    switch (g.unit) {
      case 'flat': return '+' + a + ' ' + r;
      case 'per-second': return '+' + a + ' ' + r + ' a second';
      case 'percent-max': return '+' + a + '% of max ' + r + (g.rate ? ' a second' : '');
      case 'percent': return '+' + a + '% ' + r + (g.from ? ' (of ' + g.from + ')' : '');
      case 'convert': return a + '% of ' + (g.from || 'it') + ' becomes ' + r;
      case 'orb-chance': return a + '% chance of ' + (/^[AEIOU]/.test(r) ? 'an ' : 'a ') + r;
      case 'free-cast': return 'casts cost no energy';
      case 'multiplier': return '×' + a + ' ' + r;
      default: return r + ' (amount unknown)';
    }
  }
  const TRIGGER_WORD = {
    always: 'all the time', 'status-ability': 'abilities inflict', 'ability-damage': 'abilities deal', 'weapon-status': 'weapon status', 'status-melee': 'melee status',
    'status-count': 'status effects on the target', 'energy-pickup': 'Energy Orb picked up', 'health-pickup': 'Health Orb picked up', pickup: 'pickup', 'headshot-kill': 'headshot kill',
    'heavy-kill': 'heavy attack kill', 'heavy-attack': 'heavy attack', 'melee-kill': 'melee kill', 'melee-hit': 'melee hit', channelled: 'a channelled ability is on',
    exalted: 'exalted weapon', operator: 'Operator or Drifter use', mercy: 'Mercy kill', reload: 'reload', companion: 'the companion acts', 'energy-spent': 'energy spent',
    cast: 'ability cast', 'low-energy': 'energy runs low', 'shield-break': 'shields break', lethal: 'lethal damage', 'low-health': 'low health', 'energy-depleted': 'energy runs out',
    'health-damaged': 'health damaged', 'shield-damaged': 'shields damaged', damaged: 'damaged', crit: 'critical hit', kill: 'kill', revive: 'revive', spawn: 'spawn',
    'weapon-hit': 'weapon hit', 'ability-active': 'while the ability is up', 'ability-hit': 'each enemy the ability hits', 'kill-status': 'kill with', status: 'status effect'
  };
  // A one-word detail reads on ("abilities deal Electricity"); a phrase goes in brackets ("ability cast (on the Backbeat)").
  function triggerText(t) { return (TRIGGER_WORD[t.key] || t.key) + (!t.detail ? '' : / /.test(t.detail) ? ' (' + t.detail + ')' : ' ' + t.detail); }
  // The sweep as a Markdown list for the owner: everything by kind, then what it couldn't settle.
  function markdown(result, meta) {
    const r = result || { entries: [] }, m = meta || {};
    const KINDS = [['mod', 'Mods'], ['aura', 'Auras'], ['arcane', 'Arcanes'], ['focus', 'Focus ways'], ['augment', 'Augments'], ['ability', 'Abilities'], ['helminth', 'Helminth abilities'], ['passive', 'Passives'], ['shard', 'Archon shards'], ['invigoration', 'Invigorations']];
    const cell = s => String(s == null ? '' : s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
    const row = e => '| ' + [cell((e.frame && e.kind !== 'passive' ? e.frame + ': ' : '') + e.name), cell(e.gives.map(giveText).join(' and ')), cell(triggerText(e.trigger)),
      cell([e.chance != null ? e.chance + '% chance' : '', e.cooldown != null ? e.cooldown + ' s cooldown' : '', e.stacks != null ? 'up to ' + e.stacks + '×' : '',
        e.interval != null ? 'every ' + [].concat(e.interval).join('–') + ' s' : '', e.kit && e.duration != null ? 'for ' + e.duration + ' s' : '',
        e.scope !== 'self' ? (e.scope === 'allies' ? 'allies only' : 'you and allies') : '', e.condition || ''].filter(Boolean).join(', ')),
      e.kit ? 'yes, by hand (wiki: ' + cell(e.page) + ')' : e.settled ? 'yes' : 'no'].join(' | ') + ' |';
    const out = [];
    out.push('# Pantheon — plan 20 step 2c: energy and sustain sweep (generated)', '');
    out.push('Every source of energy, health, shields and Overguard the sweep found, with what sets it off and what it gives. ' +
      'Made by `PantheonSustain.sweep` (`app/js/engine/sustain.js`) from Digital Extremes\' game data' + (m.gameVersion ? ' (game version ' + m.gameVersion + ')' : '') +
      ' and Pantheon\'s copy of the WARFRAME Wiki ability table' + (m.wikiReadAt ? ' (read ' + m.wikiReadAt + ')' : '') + '. Ability amounts are at the top rank. ' +
      '"Settled: no" means the reader could not be sure of the amount, the trigger or both: those are listed again at the end for checking.', '');
    out.push('Counts: ' + KINDS.map(([k, w]) => w.toLowerCase() + ' ' + r.entries.filter(e => e.kind === k).length).join(', ') + '. Written by hand from the wiki: ' +
      r.entries.filter(e => e.kit).length + '. Checked and not a source: ' + (r.checked || []).length + '. Not settled: ' + r.entries.filter(e => !e.settled).length + '.', '');
    for (const [k, w] of KINDS) {
      const list = r.entries.filter(e => e.kind === k);
      if (!list.length) continue;
      out.push('## ' + w, '', '| Source | Gives | When | Notes | Settled |', '|---|---|---|---|---|', ...list.map(row), '');
    }
    if ((r.checked || []).length) {
      out.push('## Checked on the wiki: not a source', '', 'The reader listed these, but their wiki pages show they restore no energy, health, shields or Overguard. Extra capacity and faster recharge are counted with the Warframe\'s stats and survival (steps 2a and 2b).', '');
      out.push('| Source | Why not | Wiki page |', '|---|---|---|');
      for (const c of r.checked) out.push('| ' + [cell((c.entry.frame && c.entry.kind !== 'passive' ? c.entry.frame + ': ' : '') + c.entry.name + ' (' + c.entry.kind + ')'), cell(c.why), cell(c.page)].join(' | ') + ' |');
      out.push('');
    }
    out.push('## Not settled: for the owner to check', '', 'Each line says why the reader stopped. The hand-written kit list (`app/js/engine/sustain-kit.js`) settles what the WARFRAME Wiki can answer; what is left here is what it can\'t.', '');
    out.push('| Source | Read as | Why | Text |', '|---|---|---|---|');
    for (const e of r.entries.filter(x => !x.settled)) out.push('| ' + [cell((e.frame && e.kind !== 'passive' ? e.frame + ': ' : '') + e.name + ' (' + e.kind + ')'), cell(e.gives.map(giveText).join(' and ') + ', ' + triggerText(e.trigger)), cell((e.why || []).join('; ')), cell(e.text.slice(0, 160))].join(' | ') + ' |');
    out.push('');
    return out.join('\n');
  }

  const api = { STATUS, TRIGGERS, SHARDS, INVIGORATIONS, triggerOf, givesOf, read, fromAbility, sweep, kitMatches, applyKit, kitTriggers, meets, forBuild, giveText, triggerText, markdown };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSustain = api;
})(typeof window !== 'undefined' ? window : globalThis);
