// Pantheon engine: timing (Kairos). Pure functions, no file or network access.
// Resets and world cycles, the daily and weekly checklist, what this week's world offers, what is coming up, and
// which of those serve a goal. Input: the helper's view of the world state (/api/world), the checklist the helper
// keeps (/api/kairos), and the things the goals still need (worked out by the page from PantheonGoals.plan).
// Every time is unix milliseconds, UTC.
'use strict';

(function (global) {
  const MINUTE = 60000, HOUR = 3600000, DAY = 86400000, WEEK = 7 * DAY;

  // ---------- Resets ----------
  // The daily reset is 00:00 UTC; the weekly reset is Monday 00:00 UTC (1 January 1970 was a Thursday).
  // (normalise, 2026-12-19) engine/time.js is the one place for them.
  const dayStart = now => PantheonTime.utcDayStart(now);
  const weekStart = now => PantheonTime.weekStart(now);
  function periodStart(period, now) { return period === 'week' ? weekStart(now) : dayStart(now); }
  function periodEnd(period, now) { return periodStart(period, now) + (period === 'week' ? WEEK : DAY); }

  // "2 d 3 h", "4 h 10 min", "25 min", "under a minute"; "" for nothing left.
  // (normalise step 8, 2026-12-19) format.js writes every length of time.
  const span = ms => PantheonFormat.span(ms);

  // ---------- World cycles ----------
  // Returns [{ id, name, state, to, next, measured }]: the state now, when it ends, and what follows.
  //   measured: true when the times come from the world state itself (Cetus and the Cambion Drift follow the Cetus
  //   bounties' expiry, which is the end of a night; the Zariman follows its own bounties' expiry); false when they
  //   are worked out from a fixed starting point and a fixed length, which can drift from the game by a little.
  // The starting points, lengths and orders are those of the community's open-source world-state parser
  // (WFCD warframe-worldstate-parser, read 2026-11-23); the lengths agree with the wiki's Reset page.
  const VALLIS_START = 1770234408000;   // 4 February 2026 19:46:48 UTC: a warm spell began
  const ZARIMAN_CORPUS = 1655182800000; // 14 June 2022 05:00 UTC: a Corpus spell on the Zariman ended
  const DUVIRI = ['Sorrow', 'Fear', 'Joy', 'Anger', 'Envy'];
  function cycles(world, now) {
    const out = [];
    const cetusTo = world && Number(world.cetusTo) > 0 ? Number(world.cetusTo) : 0;
    if (cetusTo) {
      // 150 minutes: 100 of day, then 50 of night. A night ends where the bounties expire.
      const loop = 150 * MINUTE, dayLen = 100 * MINUTE;
      const start = cetusTo + Math.floor((now - cetusTo) / loop) * loop, isDay = now - start < dayLen;
      const to = start + (isDay ? dayLen : loop);
      const length = isDay ? dayLen : loop - dayLen;   // (how long the current state lasts in all: for a ring of how far along it is, s48)
      out.push({ id: 'cetus', name: 'Plains of Eidolon', state: isDay ? 'Day' : 'Night', to, next: isDay ? 'Night' : 'Day', measured: true, length });
      out.push({ id: 'cambion', name: 'Cambion Drift', state: isDay ? 'Fass' : 'Vome', to, next: isDay ? 'Vome' : 'Fass', measured: true, length });
    }
    const zTo = world && Number(world.zarimanTo) > 0 ? Number(world.zarimanTo) : 0;
    if (zTo) {
      // 5 hours: the Corpus for 2.5, then the Grineer for 2.5. The side changes where the Zariman bounties expire.
      const full = 5 * HOUR, half = full / 2, elapsed = (((zTo - 5000 - ZARIMAN_CORPUS) % full) + full) % full;
      let corpus = full - elapsed > half, to = zTo;
      while (to <= now) { to += half; corpus = !corpus; }
      while (to - now > half) { to -= half; corpus = !corpus; }
      out.push({ id: 'zariman', name: 'Zariman', state: corpus ? 'Corpus' : 'Grineer', to, next: corpus ? 'Grineer' : 'Corpus', measured: true, length: half });
    }
    {
      // 26 minutes 40 seconds: 6:40 warm, then 20:00 cold.
      const loop = 1600000, warmLen = 400000, since = (((now - VALLIS_START) % loop) + loop) % loop, warm = since < warmLen;
      out.push({ id: 'vallis', name: 'Orb Vallis', state: warm ? 'Warm' : 'Cold', to: now + (warm ? warmLen - since : loop - since), next: warm ? 'Cold' : 'Warm', measured: false, length: warm ? warmLen : loop - warmLen });
    }
    {
      // 8 hours: 4 of day, then 4 of night.
      const half = 4 * HOUR, since = now % (2 * half), isDay = since < half;
      out.push({ id: 'earth', name: 'Earth', state: isDay ? 'Day' : 'Night', to: now + (isDay ? half - since : 2 * half - since), next: isDay ? 'Night' : 'Day', measured: false, length: half });
    }
    {
      // 10 hours: five moods of 2 hours each.
      const mood = 2 * HOUR, since = (((now - 52000) % (5 * mood)) + 5 * mood) % (5 * mood), i = Math.floor(since / mood);
      out.push({ id: 'duviri', name: 'Duviri', state: DUVIRI[i], to: now + (mood - since % mood), next: DUVIRI[(i + 1) % 5], measured: false, length: mood });
    }
    return out;
  }

  // ---------- Names for the world state's codes ----------
  const BOSS = { SORTIE_BOSS_AMAR: 'Archon Amar', SORTIE_BOSS_NIRA: 'Archon Nira', SORTIE_BOSS_BOREAL: 'Archon Boreal' };
  const SHARD = { SORTIE_BOSS_AMAR: 'Crimson', SORTIE_BOSS_NIRA: 'Amber', SORTIE_BOSS_BOREAL: 'Azure' };
  const ARCHON_ORDER = ['SORTIE_BOSS_AMAR', 'SORTIE_BOSS_NIRA', 'SORTIE_BOSS_BOREAL'];
  // "SORTIE_BOSS_ALAD" -> "Alad"; "MT_HELL_SCRUB" -> "Hell Scrub"; "CeramicDagger" -> "Ceramic Dagger".
  function plainCode(code, prefix) {
    const s = String(code || '').replace(prefix || /^$/, '');
    if (/^[A-Z0-9_]+$/.test(s)) return s.toLowerCase().split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  }
  // (s57) DE's mission type codes and the names the game shows: WFCD's warframe-worldstate-data (data/missionTypes.json,
  // read 2026-12-04), except Exterminate, which the Star Chart says where that list has "Extermination". A code not here
  // (a new mode) reads as written: "MT_HELL_SCRUB" -> "Hell Scrub". "MT_INTEL" was shown as "Intel" (the owner, s57).
  // (s58, the owner's mission review, 2026-12-08) The wiki's mission list names MT_ARENA's places "Arena" (The Index and
  // Rathuum both); MT_ARMAGEDDON, MT_COUNTER_INTEL, MT_ENDLESS_EXTERMINATION and MT_VAULTS had no name here and read
  // "Armageddon", "Counter Intel", "Endless Extermination", "Vaults": names from WFHelper's copy of DE's mission-type list,
  // checked against the wiki's ("Netracells" as the wiki writes it). MT_TAU_WAR is The Perita Rebellion's Recall missions
  // (SolNode250-252, the EE.log names each "Recall: <memory>"); MT_SALVAGE is "Ayatan Treasure Hunt" (the owner).
  // (normalise, 2026-12-19) The names above now live in the shared vocabulary (app/data/vocab.json, missionType),
  // which every page and the helper read; this table is built from it.
  const MISSION_TYPES = PantheonVocab.map('missionType', 'name');
  function missionType(code) { const c = String(code || ''); return Object.prototype.hasOwnProperty.call(MISSION_TYPES, c) ? MISSION_TYPES[c] : plainCode(c, /^MT_/); }
  // (s57) The game's names for the world state's other codes, from WFCD's warframe-worldstate-data (factionsData.json,
  // sortieData.json, read 2026-12-04); the owner's word for FC_MITW ("The Murmur", as Pantheon names that faction
  // everywhere else). A code not here reads as written.
  // (normalise, 2026-12-19) From the shared vocabulary (faction); codes the world state writes only.
  const FACTIONS = PantheonVocab.map('faction', 'name', e => e.game !== false);
  function factionName(code) { const c = String(code || ''); return FACTIONS[c] || plainCode(c, /^FC_/); }
  const SORTIE_BOSSES = { SORTIE_BOSS_HYENA: 'Hyena Pack', SORTIE_BOSS_KELA: 'Kela De Thaym', SORTIE_BOSS_VOR: 'Captain Vor', SORTIE_BOSS_RUK: 'General Sargas Ruk',
    SORTIE_BOSS_HEK: 'Councilor Vay Hek', SORTIE_BOSS_KRIL: 'Lech Kril', SORTIE_BOSS_TYL: 'Tyl Regor', SORTIE_BOSS_JACKAL: 'Jackal', SORTIE_BOSS_ALAD: 'Alad V',
    SORTIE_BOSS_AMBULAS: 'Ambulas', SORTIE_BOSS_NEF: 'Nef Anyo', SORTIE_BOSS_RAPTOR: 'Raptor', SORTIE_BOSS_PHORID: 'Phorid', SORTIE_BOSS_LEPHANTIS: 'Lephantis',
    SORTIE_BOSS_INFALAD: 'Mutalist Alad V', SORTIE_BOSS_CORRUPTED_VOR: 'Corrupted Vor', SORTIE_BOSS_PAAZUL: 'Archon Paazul' };
  const CONDITIONS = { LOW_ENERGY: 'Energy Reduction', IMPACT: 'Enemy Physical Enhancement: Impact', SLASH: 'Enemy Physical Enhancement: Slash', PUNCTURE: 'Enemy Physical Enhancement: Puncture',
    EXIMUS: 'Eximus Stronghold', MAGNETIC: 'Enemy Elemental Enhancement: Magnetic', CORROSIVE: 'Enemy Elemental Enhancement: Corrosive', VIRAL: 'Enemy Elemental Enhancement: Viral',
    ELECTRICITY: 'Enemy Elemental Enhancement: Electricity', RADIATION: 'Enemy Elemental Enhancement: Radiation', GAS: 'Enemy Elemental Enhancement: Gas',
    FIRE: 'Enemy Elemental Enhancement: Heat', EXPLOSION: 'Enemy Elemental Enhancement: Blast', FREEZE: 'Enemy Elemental Enhancement: Cold', TOXIN: 'Enemy Elemental Enhancement: Toxin',
    POISON: 'Enemy Elemental Enhancement: Toxin', HAZARD_RADIATION: 'Environmental Hazard: Radiation Pockets', HAZARD_MAGNETIC: 'Environmental Hazard: Electromagnetic Anomalies',
    HAZARD_FOG: 'Environmental Hazard: Dense Fog', HAZARD_FIRE: 'Environmental Hazard: Fire', HAZARD_ICE: 'Environmental Effect: Cryogenic Leakage', HAZARD_COLD: 'Environmental Effect: Extreme Cold',
    ARMOR: 'Augmented Enemy Armor', SHIELDS: 'Enhanced Enemy Shields', SECONDARY_ONLY: 'Weapon Restriction: Pistol Only', SHOTGUN_ONLY: 'Weapon Restriction: Shotgun Only',
    SNIPER_ONLY: 'Weapon Restriction: Sniper Only', RIFLE_ONLY: 'Weapon Restriction: Assault Rifle Only', MELEE_ONLY: 'Weapon Restriction: Melee Only', BOW_ONLY: 'Weapon Restriction: Bow Only' };
  function sortieCondition(code) { const c = String(code || '').replace(/^SORTIE_MODIFIER_/, ''); return CONDITIONS[c] || plainCode(c); }
  function bossName(code) { return BOSS[code] || SORTIE_BOSSES[code] || plainCode(code, /^SORTIE_BOSS_/); }
  // (s57) An event's name as the game shows it. The world view keeps the last part of the event's language key
  // ("HeatFissuresEventName"); the names are the game's, from WFCD's warframe-worldstate-data (data/languages.json,
  // read 2026-12-04), keyed in lower case. A key not here reads as its words without "Event Name" ("Heat Fissures").
  const EVENT_NAMES = { heatfissureseventname: 'Thermia Fractures', amalgameventname: 'Operation: Hostile Mergers', amalgameventscoreattackname: 'Operation: Hostile Mergers - Endurance',
    deck12eventname: 'Operation: Buried Debts - Deck 12', deck12glyphhunteventname: 'Operation: Buried Debts', duvirimurmureventtitle: 'Operation: Eight Claw',
    jadeshadowseventname: 'Operation: Belly of the Beast', kelaeventtitle: 'Operation: Rathuum', kelaeventbonustitle: 'Endless Rathuum', roadtotaueventname: 'Epoch Operation: Taubound',
    shadowgraphereventname: 'Operation: Atramentum', tauprequeleventname: 'Operation: Blood of Perita', fomorianrevengebattlename: 'Balor Fomorian',
    halloweennaberusname: 'Nights of Naberus', infestedplainsbountyname: 'Plague Star', valentinesfortunaname: 'Star Days', projectindextitle: 'Project Index',
    projectindexendlesstitle: 'Project Index: Endurance', waroncorpustitle: 'War on Corpus', warongrineertitle: 'War on Grineer', waroninfestedtitle: 'War on Infested',
    anniversary2017missiontitle: 'Gifts of the Lotus - Stolen!', eventalerttitle: 'Moonflesh Locus Detected' };
  function eventName(code) {
    const t = String(code || '').split('/').pop();
    if (!t) return '';
    const known = EVENT_NAMES[t.toLowerCase()];
    if (known) return known;
    const words = t.replace(/(Event)?(Name|Title)$/, '') || t;
    return plainCode(words).replace(/_/g, ' ').trim();
  }
  // True when a name already says what it is ("Operation: …"), so a page does not add "Operation: " again.
  function namesItsKind(name) { return /^(Epoch )?Operation\b|^Event\b/i.test(String(name || '')); }
  // The same words as PantheonBoosters' EVENT_WORDS (app/js/engine/boosters.js), so a booster reads alike on every page.
  const BOOSTER = { GAMEPLAY_PICKUP_AMOUNT: 'resources picked up', GAMEPLAY_KILL_XP_AMOUNT: 'affinity', GAMEPLAY_MONEY_REWARD_AMOUNT: 'credits from missions', GAMEPLAY_MONEY_PICKUP_AMOUNT: 'credits picked up', GAMEPLAY_PICKUP_RATE: 'resource drop chance' };
  function boosterText(b) {
    const what = BOOSTER[b.type] || plainCode(b.type, /^GAMEPLAY_/).toLowerCase();
    const v = Number(b.value) || 0;
    return (v === 2 ? 'Double ' : v > 0 ? v + ' times ' : '') + what;
  }

  // ---------- What the world offers now ----------
  // Returns [{ id, name, detail, to, from }] sorted by the time that matters (when it ends, or when it starts).
  //   `from` is set only for something that has not started yet (Baro on his way).
  function timeline(world, now) {
    const w = world || {}, out = [];
    // A relay's name for its code ("SaturnHUB": Kronia Relay), from the page's one list of names.
    const place = code => (global.PantheonLabels ? global.PantheonLabels.name(code) : String(code));
    const add = (id, name, detail, to, from) => { if ((to > now) || (from > now)) out.push({ id, name, detail: detail || '', to: to || 0, from: from > now ? from : 0 }); };
    add('daily', 'Daily reset', 'Daily standing and focus caps, Steel Path incursions, daily tribute', periodEnd('day', now));
    add('weekly', 'Weekly reset', 'Archon Hunt, The Circuit, Netracells, Archimedeas, weekly shops', periodEnd('week', now));
    if (w.sortie) add('sortie', 'Sortie', bossName(w.sortie.boss), Number(w.sortie.to));
    if (w.archon) add('archon', 'Archon Hunt', bossName(w.archon.boss) + (SHARD[w.archon.boss] ? ' (' + SHARD[w.archon.boss] + ' Archon Shard)' : ''), Number(w.archon.to));
    if (w.circuit) add('circuit', 'The Circuit', [(w.circuit.normal || []).length ? 'Warframes: ' + w.circuit.normal.map(c => plainCode(c)).join(', ') : '', (w.circuit.hard || []).length ? 'Steel Path Incarnon adapters: ' + w.circuit.hard.map(c => plainCode(c)).join(', ') : ''].filter(Boolean).join('. '), Number(w.circuit.to));
    if (w.trader && Number(w.trader.to) > 0) {
      if (now < Number(w.trader.from)) add('baro', 'Baro Ki\'Teer arrives', w.trader.node ? 'at ' + place(w.trader.node) : '', 0, Number(w.trader.from));
      else add('baro', 'Baro Ki\'Teer leaves', (w.trader.items || []).length + ' things for sale' + (w.trader.node ? ' at ' + place(w.trader.node) : ''), Number(w.trader.to));
    }
    if (w.vault && Number(w.vault.to) > 0) add('vault', 'Prime Resurgence changes', (w.vault.items || []).length + ' offers from Varzia', Number(w.vault.to));
    if (w.deal) add('deal', 'Darvo\'s deal', (w.deal.discount ? w.deal.discount + '% off' : '') + (w.deal.total ? ', ' + Math.max(0, w.deal.total - (w.deal.sold || 0)) + ' of ' + w.deal.total + ' left' : ''), Number(w.deal.to));
    (w.boosters || []).forEach((b, i) => add('booster' + i, boosterText(b), 'for everyone', Number(b.to)));
    if (w.nightwave) add('nightwave', 'Nightwave ends', w.nightwave.season ? 'season ' + w.nightwave.season : '', Number(w.nightwave.to));
    if (w.calendar) add('calendar', '1999 calendar season ends', '', Number(w.calendar.to));
    return out.sort((a, b) => (a.from || a.to) - (b.from || b.to));
  }

  // ---------- What is coming up ----------
  // Projects the rotations Pantheon knows the rule of, `weeks` weeks ahead. Returns [{ at, name, detail }] by time.
  // Projected, not announced: the Archon Hunt goes Amar, Nira, Boreal week by week; Baro comes every 14 days for 2.
  function upcoming(world, now, weeks) {
    const w = world || {}, out = [], n = Math.max(1, Math.min(26, weeks || 6));
    const end = now + n * WEEK;
    const boss = w.archon && ARCHON_ORDER.indexOf(w.archon.boss);
    for (let k = 1; k <= n; k++) {
      const at = weekStart(now) + k * WEEK;
      const next = boss != null && boss >= 0 ? ARCHON_ORDER[(boss + k) % 3] : null;
      out.push({ at, name: 'Weekly reset', detail: next ? 'Archon Hunt: ' + BOSS[next] + ' (' + SHARD[next] + ' Archon Shard)' : '' });
    }
    if (w.trader && Number(w.trader.from) > 0) {
      let from = Number(w.trader.from);
      const stay = Math.max(DAY, Number(w.trader.to) - from) || 2 * DAY;
      while (from + stay <= now) from += 14 * DAY;                 // an old world state: step to the visit that matters
      for (; from < end; from += 14 * DAY) { if (from > now) out.push({ at: from, name: 'Baro Ki\'Teer arrives', detail: 'stays ' + span(stay) }); }
    }
    if (w.nightwave && Number(w.nightwave.to) > now && Number(w.nightwave.to) < end) out.push({ at: Number(w.nightwave.to), name: 'Nightwave ends', detail: w.nightwave.season ? 'season ' + w.nightwave.season : '' });
    if (w.vault && Number(w.vault.to) > now && Number(w.vault.to) < end) out.push({ at: Number(w.vault.to), name: 'Prime Resurgence changes', detail: '' });
    return out.sort((a, b) => a.at - b.at);
  }

  // ---------- The checklist ----------
  // What resets each day and each week, from the wiki's Reset page (read 2026-11-23). Ticked by hand: no source
  // tells Pantheon what was done in the game, except Nightwave (R147: the inventory lists the acts done). Deep Archimedea, Temporal Archimedea and Netracells share the
  // week's five Search Pulses.
  const TASKS = [
    { id: 'sortie', name: 'Sortie', period: 'day', clock: 'sortie' },
    { id: 'standing', name: 'Syndicate standing (daily limit)', period: 'day' },
    { id: 'focus', name: 'Focus (daily limit)', period: 'day' },
    { id: 'incursions', name: 'Steel Path incursions', period: 'day' },
    { id: 'tribute', name: 'Daily tribute (log in)', period: 'day' },
    { id: 'nightwavedaily', name: 'Nightwave daily act', period: 'day' },
    { id: 'simaris', name: 'Cephalon Simaris: daily synthesis task', period: 'day' },
    { id: 'archon', name: 'Archon Hunt', period: 'week' },
    { id: 'circuit', name: 'The Circuit', period: 'week' },
    { id: 'circuitsp', name: 'The Circuit, Steel Path (Incarnon adapters)', period: 'week' },
    { id: 'netracells', name: 'Netracells (Search Pulses)', period: 'week' },
    { id: 'deeparchimedea', name: 'Deep Archimedea (Search Pulses)', period: 'week' },
    { id: 'temporalarchimedea', name: 'Temporal Archimedea (Search Pulses)', period: 'week' },
    { id: 'nightwave', name: 'Nightwave weekly and elite weekly acts', period: 'week' },
    { id: 'kahl', name: 'Kahl\'s mission (Break Narmer)', period: 'week' },
    { id: 'invigorations', name: 'Helminth Invigorations', period: 'week' },
    { id: 'maroo', name: 'Maroo\'s Ayatan treasure hunt', period: 'week' },
    { id: 'clem', name: 'Help Clem (weekly mission)', period: 'week' },
    { id: 'calendar', name: '1999 calendar (this season)', period: 'week', clock: 'calendar' },
    { id: 'descendia', name: 'The Descendia', period: 'week' },
    { id: 'eximus', name: 'Oops! All Eximus! (Fables & Frontiers)', period: 'week' },
    { id: 'initiatives', name: 'Clan weekly initiatives', period: 'week' },
    { id: 'cryobells', name: 'The Icebind (Cryobells)', period: 'week' },
    { id: 'palladino', name: 'Palladino\'s weekly offerings (Iron Wake)', period: 'week' },
    { id: 'teshin', name: 'Teshin\'s Steel Path Honors', period: 'week' },
    { id: 'bird3', name: 'Bird 3\'s weekly Archon Shard', period: 'week' },
    { id: 'kaya', name: 'Kaya\'s weekly Arcane', period: 'week' },
    { id: 'acrithis', name: 'Acrithis\'s weekly offerings', period: 'week' },
    { id: 'cavalero', name: 'Cavalero\'s weekly Incarnon market', period: 'week' },
    { id: 'yonta', name: 'Archimedean Yonta\'s weekly Kuva', period: 'week' }
  ];
  // state: { done: { id: ms }, custom: [{ id, name, period }], hidden: [id] } (from /api/kairos).
  // Returns { day: [...], week: [...], hidden: [...], left: { day, week }, ends: { day, week } }; each task is
  // { id, name, period, done, doneAt, custom, to }. A tick counts only inside the period it was made in. The Sortie
  // does not change at the daily reset but at its own hour, so its period is the running Sortie's when the world
  // state (`world`, optional) has one.
  // Nightwave acts (R147): the season's running acts from the world state, each marked done when the inventory's
  // act history holds its id AND its progress has reached the target (DE's export; at least 1 without it). The
  // history alone is not enough: the game adds an act to it when the act is handed out, not when it is finished
  // (session 15.5: Clem, Beast Slayer, Railjack and others listed there at 0 progress). nw: PantheonAccount.buildAccount().nightwave ({ history, progress, standing }).
  // info(path) -> { name, required, standing } from DE's Nightwave export, or null.
  // Returns { tag, daily: [...], weekly: [...] } with acts { id, short, name, done, progress, required, standing, to },
  // or null without the world state's acts or without the account's act history.
  // (s57, the owner: "The nightwave challenges aren't labeled correctly nor do they show their progress values") An
  // act's name, words, target and standing from the WARFRAME Wiki's Nightwave/Acts table (app/data/wiki/
  // nightwave-acts.json: { acts: { name: { file, task, kind } } }), for when DE's Nightwave export is not in its index
  // (it was not on 2026-12-06, so every act showed its game id). Paired by the act's game path: its last part without
  // "SeasonDaily" / "SeasonWeekly[Hard|Permanent]" and a trailing number is the wiki's icon file ("SeasonDailyDeploy
  // AirSupport" -> DeployAirSupport.png); where acts share an icon, the one of the same kind. The target is the first
  // number in the words ("Kill 150 Enemies with Heat Damage": 150; none: 1). The standing by kind, as the game's tiles
  // show it (read in the game, 2026-12-05): daily 1,000, weekly 4,500, elite weekly 7,000. A Permanent Weekly act
  // carries its numeral ("Mission Complete XVII", from SeasonWeeklyPermanentCompleteMissions17).
  const NW_STANDING = { daily: 1000, weekly: 4500, elite: 7000 };
  function roman(n) {
    let x = Math.floor(Number(n) || 0), out = '';
    for (const [v, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (x >= v) { out += s; x -= v; }
    return out;
  }
  function actFromWiki(path, doc) {
    const acts = doc && doc.acts;
    if (!acts) return null;
    const short = String(path || '').split('/').pop();
    const m = /^Season(Daily|WeeklyHard|WeeklyPermanent|Weekly)?(.*?)(Easy|Medium|Hard)?(\d+)?$/.exec(short);
    if (!m) return null;
    const kind = m[1] === 'Daily' ? 'daily' : m[1] === 'WeeklyHard' ? 'elite' : 'weekly';
    const target = text => { const n = /\d[\d,]*/.exec(String(text || '')); return n ? Number(n[0].replace(/,/g, '')) : 1; };
    // First by its game path (WFCD's names, doc.byPath: "Short Circuit", "Mission Complete XVII"), which pairs exactly.
    const named = doc.byPath && doc.byPath[short.toLowerCase()];
    // (2026-12-27) The game's own target and standing where the table has them: the words' first number isn't always the
    // target ("Kill 20 enemies in 5 seconds" is done once, not 20 times, and never read as done).
    if (named && named.name) return { name: named.name, task: named.task || '', required: named.required || target(named.task), standing: named.standing || NW_STANDING[kind], kind };
    const stem = m[2].toLowerCase().replace(/[^a-z0-9]/g, '');
    const hits = Object.entries(acts).filter(([, a]) => a && a.file && a.file.replace(/\.png$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '') === stem);
    if (!hits.length) return null;
    const [name, a] = hits.find(([, x]) => x.kind === kind) || hits[0];
    const n = /\d[\d,]*/.exec(String(a.task || ''));
    const permanent = m[1] === 'WeeklyPermanent' && m[4] ? ' ' + roman(m[4]) : '';
    return { name: name + permanent, task: String(a.task || ''), required: n ? Number(n[0].replace(/,/g, '')) : 1, standing: NW_STANDING[a.kind || kind] || null, kind: a.kind || kind };
  }

  // since (optional, 2026-12-25): the acts the game's log saw finished after that copy ([{ key, at }]): done at once, and
  // marked fromLog until the next copy has them.
  function nightwaveActs(world, nw, now, info, since) {
    const w = world && world.nightwave;
    if (!w || !Array.isArray(w.acts) || !w.acts.length || !nw || !Array.isArray(nw.history)) return null;
    const doneIds = new Set(nw.history.map(h => String(h.id || '').toLowerCase()).filter(Boolean));
    const out = { tag: w.tag || '', daily: [], weekly: [] };
    for (const a of w.acts) {
      if (!a || !a.path || !(Number(a.from) <= now && Number(a.to) > now)) continue;
      const short = String(a.path).split('/').pop(), i = (info && info(a.path)) || {};
      const kept = (nw.progress && nw.progress[short]) || 0, required = i.required || null;
      const known = !!a.id && doneIds.has(String(a.id).toLowerCase()) && kept >= (required || 1);
      const fromLog = !known && (since || []).some(x => x && x.key === short && Number(x.at) >= Number(a.from) && Number(x.at) < Number(a.to));
      const act = { id: a.id, short, name: i.name || short, done: known || fromLog, fromLog,
        progress: fromLog ? Math.max(kept, required || 1) : kept, required, standing: i.standing || null, task: i.task || '', from: Number(a.from), to: Number(a.to), elite: /WeeklyHard/.test(short) };
      (a.daily ? out.daily : out.weekly).push(act);
    }
    out.daily.sort((a, b) => b.from - a.from);
    out.weekly.sort((a, b) => Number(a.done) - Number(b.done) || Number(a.elite) - Number(b.elite) || a.name.localeCompare(b.name));
    return out;
  }

  // ---------- What the game shows done (plan 21, s39) ----------
  // facts: PantheonAccount.kairosFacts(inventory) (or buildAccount().kairos). Returns { tasks: { id: { done, detail,
  // tiers } }, locked: [ids] }: a task the game shows done ticks itself; `detail` is what the row says either way
  // ("2 of 3 missions"). `locked` are tasks the account has not unlocked yet, hidden from the checklist.
  // Only data tied to this period is used: the world state's Sortie and Archon Hunt ids, dates inside this day or
  // week, expiries still ahead. The daily limits left count only when the inventory is from today (NextRefill is the
  // coming daily reset). Facts from an inventory imported before s39 (`known` false) give nothing.
  const INCURSIONS_PER_DAY = 6;   // wiki, The Steel Path (read 2026-11-25): "6 Steel Path Incursions" a day
  const SHOPS = { acrithis: /\/AcrithisVendorManifest$/ };   // weekly shops whose game path is confirmed (owner's inventory)
  // A reward of The Circuit that is an Incarnon Genesis adapter (game path under MiscItems/IncarnonAdapters).
  function isAdapter(path) { return /\/IncarnonAdapters\//.test(String(path || '')) || /IncarnonUnlocker$/.test(String(path || '')); }
  function tierText(c) { const n = c.tiers.filter(x => x.xp > 0 && c.earn >= x.xp).length; return 'tier ' + n + ' of ' + c.tiers.length; }
  function fromGame(facts, world, now, opts) {
    const f = facts, out = { tasks: {}, locked: [] };
    if (!f || !f.known) return out;
    const w = world || {}, day0 = dayStart(now), week0 = weekStart(now), weekEnd = periodEnd('week', now);
    const set = (id, done, detail, extra) => { out.tasks[id] = Object.assign({ done: !!done, detail: detail || '' }, extra || {}); };
    const today = f.nextRefill === periodEnd('day', now);   // the inventory was read after today's daily reset
    const nf = n => Math.round(n).toLocaleString(PantheonFormat.locale());
    // Sortie and Archon Hunt: missions done carry the running one's id; the last reward names it.
    const missions = (id, lastId, total) => {
      if (!id) return null;
      const n = new Set((f.sorties || []).filter(s => s.id === id).map(s => s.node)).size;
      return lastId === id || n >= total ? { done: true, n: total } : { done: false, n };
    };
    const so = w.sortie && Number(w.sortie.to) > now ? missions(w.sortie.id, f.lastSortie, 3) : null;
    if (so) set('sortie', so.done, so.done ? 'done' : so.n + ' of 3 missions');
    const ar = w.archon && Number(w.archon.to) > now ? missions(w.archon.id, f.lastArchon, 3) : null;
    if (ar) set('archon', ar.done, ar.done ? 'done' : ar.n + ' of 3 missions');
    // Daily limits left (and the daily tribute: any login since the reset claims it).
    if (today) {
      const left = f.dailyStanding && f.dailyStanding.all;
      if (left != null) set('standing', left <= 0, left <= 0 ? 'limit reached' : nf(left) + ' standing left today');
      if (f.dailyFocus != null) set('focus', f.dailyFocus <= 0, f.dailyFocus <= 0 ? 'limit reached' : nf(f.dailyFocus) + ' focus left today');
      set('tribute', true, 'you logged in today');
    }
    // Dated missions: Steel Path incursions (HardDaily1...), Maroo (TreasureHunt...), Clem (GetClem).
    const since = (re, from) => (f.periodic || []).filter(p => re.test(p.tag) && p.at >= from && p.at < from + (from === day0 ? DAY : WEEK)).length;
    const inc = since(/^HardDaily\d+$/, day0);
    if (f.steelPath) set('incursions', inc >= INCURSIONS_PER_DAY, inc + ' of ' + INCURSIONS_PER_DAY + ' done today');
    if (since(/^TreasureHunt[A-Z]*$/, week0)) set('maroo', true, 'done'); else set('maroo', false, '');
    if (since(/^GetClem$/, week0)) set('clem', true, 'done'); else set('clem', false, '');
    // The Circuit: this week's entry per mode, with every tier (reached, claimed, Incarnon adapter).
    for (const [cat, id] of [['EXC_NORMAL', 'circuit'], ['EXC_HARD', 'circuitsp']]) {
      const c = (f.circuit || []).find(x => x.category === cat && x.expiry > now && x.expiry <= weekEnd + DAY);
      if (!c || !c.tiers.length) { set(id, false, 'not started this week'); continue; }
      const tiers = c.tiers.map(x => ({ xp: x.xp, reached: x.xp > 0 && c.earn >= x.xp, claimed: x.xp > 0 && c.claim >= x.xp, items: x.items, adapter: x.items.some(isAdapter) }));
      set(id, tiers.every(x => x.reached), tierText(c), { tiers });
    }
    // The Descendia: this week's floors per mode; done when the normal mode's top floor is claimed.
    const desc = m => (f.descent || []).find(x => x.category === m && x.expiry > now && x.expiry <= weekEnd + DAY);
    const dn = desc('DM_COH_NORMAL'), dh = desc('DM_COH_HARD');
    if (dn || dh) {
      const top = d => Math.max(0, ...d.floors);
      const txt = (d, label) => d ? label + 'floor ' + d.floorClaimed + ' of ' + top(d) : '';
      set('descendia', !!dn && dn.floorClaimed >= top(dn) && top(dn) > 0, [txt(dn, ''), txt(dh, 'Steel Path ')].filter(Boolean).join(', '));
    } else set('descendia', false, 'not started this week');
    // Helminth Invigorations: an invigoration lasts 7 days, so one applied this week ends after next Monday.
    // Three invigorations a week (the Helminth offers three Warframes). The override, unlocked after ten in all, lets you pick
    // another Warframe but still uses one of the three (owner, s39).
    if (f.helminth) { const n = (f.invigorated || []).filter(e => e - WEEK >= week0 && e - WEEK < weekEnd).length; set('invigorations', n >= 3, n + ' of 3 used'); }
    // Weekly shops: a purchase whose limit has not reset yet.
    for (const [id, re] of Object.entries(SHOPS)) {
      const v = (f.vendors || []).find(x => re.test(x.vendor));
      const n = v ? v.bought.filter(b => b.expiry > now && b.expiry <= weekEnd + DAY).reduce((s, b) => s + b.count, 0) : 0;
      set(id, n > 0, n ? nf(n) + ' bought this week' : '');
    }
    // The 1999 calendar: per season. LastCompletedDayIdx counts the season's days (0 is the first).
    if (w.calendar && f.calendar && w.calendar.days > 0) {
      const same = (!w.calendar.season || f.calendar.season === w.calendar.season) && (w.calendar.year == null || f.calendar.year == null || f.calendar.year === w.calendar.year);
      const n = same && f.calendar.lastDay != null ? Math.max(0, Math.min(w.calendar.days, f.calendar.lastDay + 1)) : 0;
      set('calendar', n >= w.calendar.days, n + ' of ' + w.calendar.days + ' days done');
    }
    // Simaris: today's target only (whether it was handed in is not yet clear from the inventory).
    if (today && f.simaris && f.simaris.scans) out.tasks.simaris = { done: false, detail: 'today: ' + f.simaris.scans + ' scans of ' + f.simaris.enemies.map(e => (opts && typeof opts.enemyName === 'function' && opts.enemyName(e)) || plainCode(String(e).split('/').pop().replace(/(Agent|Avatar)$/, ''))).join(' or '), info: true };
    // Not unlocked yet.
    const has = tag => (f.syndicates || []).indexOf(tag) >= 0;
    const lock = (cond, ...ids) => { if (cond) out.locked.push(...ids); };
    lock(!f.steelPath, 'incursions', 'circuitsp', 'teshin');
    lock(f.unlocked && f.unlocked.deepArchimedea === 0, 'deeparchimedea');
    lock(f.unlocked && f.unlocked.temporalArchimedea === 0, 'temporalarchimedea');
    lock(!has('KahlSyndicate'), 'kahl');
    lock(!has('HexSyndicate'), 'calendar', 'cavalero');
    lock(!has('EntratiLabSyndicate'), 'netracells', 'bird3');
    lock(!has('ZarimanSyndicate'), 'yonta');
    lock(!f.helminth, 'invigorations');
    return out;
  }

  // nwActs (optional): nightwaveActs(...). The two Nightwave tasks then tick themselves from the game: the daily
  // when the newest daily act is done, the weekly when every weekly and elite weekly act is done. A row ticked so
  // carries `auto: true` and `detail` (e.g. "4 of 7 acts done"); a tick by hand still counts.
  // game (optional): fromGame(...). Tasks the game shows done tick themselves the same way (`auto: true`), every
  // task it knows about gets its `detail` (and The Circuit its `tiers`), and tasks not unlocked yet go to `locked`
  // (not counted) unless the player chose to show them (state.shown).
  // Tasks with their own clock: the Sortie (the running Sortie's hours) and the 1999 calendar (the season's dates).
  function checklist(state, now, world, nwActs, game) {
    const s = state || {}, done = s.done || {}, hidden = new Set(s.hidden || []), shown = new Set(s.shown || []);
    const g = game || { tasks: {}, locked: [] }, locked = new Set(g.locked || []);
    const all = TASKS.map(t => Object.assign({ custom: false }, t)).concat((s.custom || []).filter(t => t && t.id && t.name).map(t => ({ id: t.id, name: t.name, period: t.period === 'week' ? 'week' : 'day', custom: true })));
    const out = { day: [], week: [], hidden: [], locked: [], left: { day: 0, week: 0 }, ends: { day: periodEnd('day', now), week: periodEnd('week', now) } };
    const sortie = world && world.sortie && Number(world.sortie.from) <= now && Number(world.sortie.to) > now ? world.sortie : null;
    const season = world && world.calendar && Number(world.calendar.from) <= now && Number(world.calendar.to) > now ? world.calendar : null;
    for (const t of all) {
      const own = t.clock === 'sortie' ? sortie : t.clock === 'calendar' ? season : null;
      const from = own ? Number(own.from) : periodStart(t.period, now), to = own ? Number(own.to) : periodEnd(t.period, now);
      const at = Number(done[t.id]) || 0, row = Object.assign({}, t, { doneAt: at, done: at >= from && at <= now + MINUTE, to });
      const seen = g.tasks && g.tasks[t.id];
      if (seen) {
        if (seen.detail) row.detail = seen.detail;
        if (seen.tiers) row.tiers = seen.tiers;
        if (seen.done && !row.done) { row.done = true; row.auto = true; }
      }
      const acts = nwActs ? (t.id === 'nightwavedaily' ? nwActs.daily.slice(0, 1) : t.id === 'nightwave' ? nwActs.weekly : null) : null;
      if (acts && acts.length) {
        const n = acts.filter(a => a.done).length;
        row.detail = t.id === 'nightwavedaily' ? (acts[0].done ? 'done in the game' : acts[0].name + (acts[0].required ? ' (' + acts[0].progress + ' of ' + acts[0].required + ')' : ''))
          : n + ' of ' + acts.length + ' acts done';
        if (n === acts.length && !row.done) { row.done = true; row.auto = true; }
      }
      if (hidden.has(t.id)) { out.hidden.push(row); continue; }
      if (locked.has(t.id) && !shown.has(t.id)) { out.locked.push(row); continue; }
      out[t.period].push(row);
      if (!row.done) out.left[t.period]++;
    }
    return out;
  }

  // ---------- What serves a goal ----------
  // wanted: [{ id, name, goal }] - the things the goals still need and the goals' own things (`goal`: true).
  // Returns [{ kind, text, to, id }] soonest end first: Baro, Darvo, invasion and alert rewards by game id; The
  // Circuit's choices by name; a booster for everyone when anything at all is still to gather.
  // Not yet weighed by time saved (plan 10, section 5 asks for 10% of a goal's remaining time): Pantheon has no
  // time model for a goal, so everything that matches is shown, with how much of the need a reward covers.
  function itemKey(id) { return PantheonCodex.idOf(id); }
  function squash(s) { return PantheonCodex.nameKey(s); }
  //   opts.nodeName(code): the name of a star chart node, when the caller knows it ('' otherwise). (A function in
  //     place of opts is taken as nodeName.)
  //   opts.itemName(id), opts.relicRewards(id): the name of a thing Varzia sells, and what a relic she sells can
  //     hold (game ids), so a relic is matched by what is inside it.
  // A wanted thing may carry `count` (how many are still needed): a reward then says how much of that it covers,
  // as `gives` and `need` and in its text.
  function alerts(world, wanted, now, opts) {
    const w = world || {}, list = wanted || [], out = [];
    const o = typeof opts === 'function' ? { nodeName: opts } : (opts || {});
    const at = code => { const n = (o.nodeName && o.nodeName(code)) || ''; return n ? ' at ' + n : ''; };
    const many = n => (n > 1 ? Math.round(n).toLocaleString(PantheonFormat.locale()) + ' ' : '');
    const cover = (x, n) => (x.count > 1 ? ' (' + Math.min(n, x.count).toLocaleString(PantheonFormat.locale()) + ' of the ' + Math.round(x.count).toLocaleString(PantheonFormat.locale()) + ' you still need)' : '');
    const share = (x, n) => (x.count > 0 ? { gives: Math.min(n, x.count), need: x.count } : {});
    if (!list.length) return out;
    const byKey = new Map(list.map(x => [itemKey(x.id), x]));
    const hit = id => byKey.get(itemKey(id));
    if (w.trader && now >= Number(w.trader.from) && now < Number(w.trader.to)) {
      for (const id of w.trader.items || []) { const x = hit(id); if (x) out.push({ kind: 'baro', text: 'Baro Ki\'Teer has ' + x.name, to: Number(w.trader.to), id: x.id }); }
    }
    if (w.deal && Number(w.deal.to) > now) { const x = hit(w.deal.item); if (x) out.push({ kind: 'deal', text: 'Darvo sells ' + x.name + (w.deal.discount ? ' at ' + w.deal.discount + '% off' : ''), to: Number(w.deal.to), id: x.id }); }
    for (const inv of w.invasions || []) {
      for (const r of (inv.rewards || [])) { const x = hit(r.item); if (x) out.push(Object.assign({ kind: 'invasion', text: 'An invasion' + at(inv.node) + ' rewards ' + many(r.count) + x.name + cover(x, r.count), to: 0, id: x.id }, share(x, r.count))); }
    }
    for (const a of w.alerts || []) {
      if (!(Number(a.to) > now)) continue;
      for (const r of (a.rewards || [])) { const x = hit(r.item); if (x) out.push(Object.assign({ kind: 'alert', text: 'An alert' + at(a.node) + ' rewards ' + many(r.count) + x.name + cover(x, r.count), to: Number(a.to), id: x.id }, share(x, r.count))); }
    }
    if (w.vault && (!(Number(w.vault.to) > 0) || Number(w.vault.to) > now)) {
      // Prime Resurgence: a thing Varzia sells outright, or a relic of hers that can hold a wanted part.
      const seen = new Set();
      for (const id of w.vault.items || []) {
        const x = hit(id);
        if (x) { out.push({ kind: 'vault', text: 'Varzia sells ' + x.name + ' (Prime Resurgence)', to: Number(w.vault.to) || 0, id: x.id }); continue; }
        const holds = [];
        for (const inside of (o.relicRewards && o.relicRewards(id)) || []) {
          const y = hit(inside);
          if (!y || seen.has(id + '|' + y.id)) continue;
          seen.add(id + '|' + y.id);
          holds.push(y);
        }
        if (holds.length) out.push({ kind: 'vault', text: 'Varzia sells ' + ((o.itemName && o.itemName(id)) || 'a relic') + ', which can hold ' + holds.map(y => y.name).join(' and ') + ' (Prime Resurgence)', to: Number(w.vault.to) || 0, id: holds[0].id });
      }
    }
    if (w.circuit && Number(w.circuit.to) > now) {
      // The Circuit names its choices by short name ("Garuda", "CeramicDagger"): matched to a goal's own thing by name.
      const goals = list.filter(x => x.goal);
      for (const c of w.circuit.normal || []) { const k = squash(c); const x = k && goals.find(g => squash(g.name) === k); if (x) out.push({ kind: 'circuit', text: 'The Circuit offers ' + x.name + ' this week', to: Number(w.circuit.to), id: x.id }); }
      for (const c of w.circuit.hard || []) { const k = squash(c); const x = k && goals.find(g => { const n = squash(g.name); return n.includes('incarnon') && n.startsWith(k); }); if (x) out.push({ kind: 'circuit', text: 'The Steel Path Circuit offers ' + x.name + ' this week', to: Number(w.circuit.to), id: x.id }); }
    }
    const gather = list.filter(x => !x.goal).length;
    for (const b of w.boosters || []) {
      if (Number(b.to) > now && (b.type === 'GAMEPLAY_PICKUP_AMOUNT' || b.type === 'GAMEPLAY_PICKUP_RATE') && gather) out.push({ kind: 'booster', text: boosterText(b) + ' for everyone: a good time to gather what your goals need', to: Number(b.to), id: '' });
    }
    return out.sort((a, b) => (a.to || Infinity) - (b.to || Infinity));
  }

  // ---------- This week's agenda ----------
  // One list of what to do, soonest deadline first: what serves a goal, then what is not ticked yet.
  // Returns [{ text, to, kind }]; kind is 'goal', 'day' or 'week'.
  function agenda(alertList, list, now) {
    const out = (alertList || []).map(a => ({ text: a.text, to: a.to || 0, kind: 'goal' }));
    for (const period of ['day', 'week']) for (const t of (list && list[period]) || []) if (!t.done) out.push({ text: t.name, to: t.to || list.ends[period], kind: period });
    const rank = { goal: 0, day: 1, week: 2 };
    return out.sort((a, b) => (a.to || Infinity) - (b.to || Infinity) || rank[a.kind] - rank[b.kind]);
  }

  // ---------- The week, day by day (roadmap E3 "Kybernetes"; plan 27 item 5, s50) ----------
  // The agenda laid out over the days left until the weekly reset (days by the game's clock, UTC). It orders; it does
  // not say how long anything takes.
  //   today's tasks not ticked, and whatever for a goal ends today, go on today;
  //   a thing for a goal that ends on a later day goes on that day (the last day it can be done);
  //   a thing for a goal with no end, or one that ends after the reset, and the weekly tasks not ticked go under
  //   "any day": `anyDay`, the weekly tasks marked with the reset as their end.
  // Returns { days: [{ day (ms, UTC midnight), today, items: [{ text, to, kind }] }] (today first, every day to the
  // reset, empty days kept), anyDay: [...], weekEnd }.
  function weekPlan(alertList, list, now) {
    const start = dayStart(now), weekEnd = periodEnd('week', now), days = [];
    for (let d = start; d < weekEnd; d += DAY) days.push({ day: d, today: d === start, items: [] });
    const anyDay = [];
    for (const a of agenda(alertList, list, now)) {
      if (a.kind === 'day') { days[0].items.push(a); continue; }
      if (a.kind === 'week' || !(a.to > 0) || a.to > weekEnd) { anyDay.push(a); continue; }
      if (a.to <= now) continue;
      // An end at midnight sharp belongs to the day before it.
      const i = Math.min(days.length - 1, Math.max(0, Math.floor((a.to - 1 - start) / DAY)));
      days[i].items.push(a);
    }
    return { days, anyDay, weekEnd };
  }

  // ---------- Progress (invasions, alerts, events and operations, construction) ----------
  // What the world state says about how far each running thing has got, as fractions for the page's bars.
  // Invasions: Count runs from -Goal (the defenders have won) to +Goal (the attackers have won); an Infested
  // outbreak is only fought on the defenders' side and starts at 0, so its share is how much of it is cleared.
  // Events and operations: Count of Goal (community progress) with the milestones (InterimGoals) and their
  // rewards; HealthPct when the world state gives one (what is left of the enemy or the thing defended).
  // opts.isWanted(itemId) -> true marks rewards a goal needs. Kept to older JavaScript (chakra.dll reads this file).
  const PROJECTS = ['Fomorian', 'Razorback'];
  function clamp01(x) { return x > 1 ? 1 : x < 0 ? 0 : x; }
  function progress(world, now, opts) {
    const w = world || {}, o = opts || {};
    const mark = function (list) { return (list || []).map(function (r) { return { item: r.item, count: r.count || 1, wanted: !!(o.isWanted && o.isWanted(r.item)) }; }); };
    const timeShare = function (from, to) { return from > 0 && to > from ? clamp01((now - from) / (to - from)) : null; };
    const invasions = (w.invasions || []).map(function (v) {
      const goal = Number(v.goal) || 0, count = Number(v.count) || 0, infested = v.attacker === 'FC_INFESTATION';
      const attackerShare = goal > 0 ? clamp01((1 + count / goal) / 2) : null;
      return { id: v.id || '', node: v.node || '', attacker: v.attacker || '', defender: v.defender || '', infested: infested, from: v.from || 0,
        attackerShare: infested ? null : attackerShare, defenderShare: goal > 0 ? (infested ? clamp01(-count / goal) : 1 - attackerShare) : null,
        attackerRewards: infested ? [] : mark(v.attackerRewards), defenderRewards: mark(v.defenderRewards) };
    });
    const alerts = (w.alerts || []).filter(function (a) { return !(a.to > 0 && a.to <= now); }).map(function (a) {
      return { node: a.node || '', type: a.type || '', from: a.from || 0, to: a.to || 0, timeShare: timeShare(a.from, a.to), rewards: mark(a.rewards) };
    });
    const goals = (w.goals || []).filter(function (g) { return !(g.to > 0 && g.to <= now); }).map(function (g) {
      const goal = Number(g.goal) || 0, count = Number(g.count) || 0;
      const milestones = (g.interimGoals || []).map(function (at, i) {
        return { at: Number(at) || 0, share: goal > 0 ? clamp01((Number(at) || 0) / goal) : null, reached: count >= (Number(at) || 0), rewards: mark((g.interimRewards || [])[i]) };
      });
      const name = eventName(g.desc || g.tag) || 'Event';
      return { id: g.id || '', name: name, tag: g.tag || '', node: g.node || '', faction: g.faction || '', personal: !!g.personal, clan: !!g.clan,
        from: g.from || 0, to: g.to || 0, timeShare: timeShare(g.from, g.to), count: g.count == null ? null : count, goal: goal || null,
        share: goal > 0 ? clamp01(count / goal) : null, health: g.healthPct == null ? null : clamp01(Number(g.healthPct)),
        milestones: milestones, rewards: mark(g.rewards) };
    });
    const projects = (w.projects || []).slice(0, PROJECTS.length).map(function (p, i) { return { name: PROJECTS[i], share: clamp01((Number(p) || 0) / 100) }; });
    return { invasions: invasions, alerts: alerts, goals: goals, projects: projects };
  }

  const api = { actFromWiki, NW_STANDING, missionType, MISSION_TYPES, factionName, sortieCondition, eventName, namesItsKind, dayStart, weekStart, periodStart, periodEnd, span, cycles, timeline, upcoming, checklist, nightwaveActs, fromGame, isAdapter, alerts, agenda, weekPlan, progress, bossName, boosterText, plainCode, TASKS, INCURSIONS_PER_DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonKairos = api;
})(typeof window !== 'undefined' ? window : globalThis);
