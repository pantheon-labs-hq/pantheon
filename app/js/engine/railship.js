// Pantheon engine: a Railjack's own numbers (s57, the owner: "Guided path and railjack"). Pure functions.
// From the wiki (app/data/wiki/railjack.json, tools/data/update_wiki_tables.py --railjack):
//   - the parts' ranges per Mk and House: Shield Array and Plating give the Railjack's totals (shield, recharge %/s, the
//     recharge delay cut; hull, armour), the starter Sigma ones being the bare ship; Engines give their own bonus to
//     speed and boost;
//   - the guns (Module:Weapons/data/railjack): every turret and ordnance by DE's path with its first attack.
// The Engines page's formulas (quoted there): "Total Base Speed = [150 + (Additional Engine Speed)] x (1 + Bonus % from
// Conic Nozzle)", "Total Boost Multiplier = [1.25 + (Additional Boost Multiplier)] x (1 + Bonus % from Ion Burn)".
// A part's roll (the account's, a fraction of its range like a riven's) gives its value within the range: least + roll x
// (most - least). A gun recovered at Mk II or above carries an innate bonus to Damage or Fire Rate of 30-60% (the wiki's
// Armaments page), its roll placed the same way. The Plexus's always-on lines are counted: "+N% Hull and Armor",
// "+N% Max Shields and Shield Recharge", "+N% Railjack Speed", "+N% Railjack Boost Speed", "+N% Turret Damage",
// "+N% Turret Critical Chance", "+N% Turret Critical Damage", "+N% Ordnance Damage"; a line that depends on something
// ("per enemy", "while", "when", "chance") stays in words.
// (s59, roadmap [24]) Each gun also gets how much of the time it can fire (turret heat, or the ordnance's reload) and so
// its damage a second kept up, its Munitions (ordnance), and its numbers against a Railjack enemy the way a Warframe's
// gun is worked out (PantheonWeapon.versusTarget). The heat rules are the Railjack/Armaments page's (railjack.json heat).
'use strict';

(function (global) {
  const INNATE = [0.3, 0.6];
  const PART_TAGS = { shield: { shield: 'ShieldMax', delayCut: 'ShieldRegenDelay', recharge: 'ShieldRegenRate' }, engines: { speed: 'EngineSpeed', boost: 'BoostSpeed' }, plating: { hull: 'Hull', armor: 'Armour' } };
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const within = (range, roll) => (Array.isArray(range) ? num(range[0]) + (num(range[1]) - num(range[0])) * Math.max(0, Math.min(1, roll == null ? 1 : num(roll))) : null);

  // One part's numbers. kind 'shield' | 'engines' | 'plating'; part { house, mark ('Mk I'..'Mk III' | 'starter'),
  // rolls: { <DE tag>: fraction } } (no roll: the top of its range). Returns { stat: value } or null.
  function partStats(table, kind, part) {
    const tiers = table && table.parts && table.parts[kind];
    if (!tiers || !part) return null;
    const row = (tiers[part.mark] || {})[part.mark === 'starter' ? 'Sigma' : part.house];
    if (!row) return null;
    const out = {};
    for (const [stat, tag] of Object.entries(PART_TAGS[kind])) if (row[stat]) out[stat] = within(row[stat], (part.rolls || {})[tag]);
    return out;
  }

  // The Plexus's always-on lines as bonuses: { hull, armor, shield, recharge, speed, boost, turretDamage, turretCrit,
  // turretCritDamage, ordnanceDamage } (fractions), and the lines left in words.
  const RULES = [
    [/^\+([\d.]+)% Hull and Armor$/i, ['hull', 'armor']], [/^\+([\d.]+)% Max Shields and Shield Recharge$/i, ['shield', 'recharge']],
    [/^\+([\d.]+)% Hull$/i, ['hull']], [/^\+([\d.]+)% Armor$/i, ['armor']], [/^\+([\d.]+)% (Max(imum)? )?Shields?( Capacity)?$/i, ['shield']],
    [/^\+([\d.]+)% Railjack Speed$/i, ['speed']], [/^\+([\d.]+)% Railjack Boost Speed$/i, ['boost']],
    [/^\+([\d.]+)% Turret Damage$/i, ['turretDamage']], [/^\+([\d.]+)% Turret Critical Chance$/i, ['turretCrit']],
    [/^\+([\d.]+)% Turret Critical Damage$/i, ['turretCritDamage']], [/^\+([\d.]+)% Ordnance Damage$/i, ['ordnanceDamage']]
  ];
  function plexusBonuses(lines) {
    const b = {}, words = [];
    for (const l of lines || []) {
      const text = String((l && l.text) || l || '').trim();
      const rule = RULES.find(r => r[0].test(text));
      if (!rule) { words.push(text); continue; }
      const v = Number(rule[0].exec(text)[1]) / 100;
      for (const k of rule[1]) b[k] = (b[k] || 0) + v;
    }
    return { bonus: b, words };
  }

  // (s59, roadmap [24]) How much of the time a gun can fire. A turret by the Railjack/Armaments page's "Turret Heat"
  // (railjack.json `heat`): each shot adds its heat (20% less from Gunnery rank 6), it cools at 500 heat a second only
  // while not firing, and at 1000 it overheats for 3 s (1.5 s from Gunnery rank 7) without cooling; from Gunnery rank 9
  // a reload while overheated cools it to 0 in 0.5 s. Two ways to fire, the better one taken:
  //   - "managed": stop short of overheating and let it cool; firing share = cool / (cool + heat a shot x shots a second);
  //   - "overheat": fire until it overheats, then wait the overheat and let it cool from full (cap / cool) or vent it.
  // Ordnance by its magazine and reload: share = (magazine / fire rate) / (that + reload).
  // Returns { share, way, heatPerShot, shots (before it overheats), burst (s), downtime (s) } or null (no figures).
  const HEAT = { cap: 1000, coolPerSecond: 500, overheat: 3, gunneryHeatCut: { rank: 6, cut: 0.2 }, gunneryOverheat: { rank: 7, seconds: 1.5 }, gunneryVent: { rank: 9, seconds: 0.5 } };
  function firing(gun, heat, gunneryRank) {
    if (!gun || !(num(gun.fireRate) > 0)) return null;
    const rate = num(gun.fireRate), g = num(gunneryRank);
    // A gun whose "magazine" is not a heat capacity (ordnance; the Tunguska Cannon, which fires Dome Charges) fires and reloads.
    if (gun.kind !== 'turret' || (num(gun.heatCap) > 0 && num(gun.heatCap) < 100)) {
      const mag = Math.max(1, num(gun.heatCap) || 1), reload = num(gun.reload);
      if (!(reload > 0)) return null;
      const burst = mag / rate;
      return { share: burst / (burst + reload), way: 'reload', heatPerShot: null, shots: mag, burst, downtime: reload };
    }
    const H = Object.assign({}, HEAT, heat || {}), hps0 = num(gun.heatPerShot);
    if (!(hps0 > 0)) return { share: 1, way: 'no heat', heatPerShot: 0, shots: null, burst: null, downtime: 0 };
    const cap = num(gun.heatCap) || H.cap, cool = H.coolPerSecond;
    const hps = hps0 * (g >= H.gunneryHeatCut.rank ? 1 - H.gunneryHeatCut.cut : 1);
    const shots = Math.ceil(cap / hps), burst = shots / rate;
    const vent = g >= H.gunneryVent.rank ? H.gunneryVent.seconds : null;
    const downtime = vent != null ? vent : (g >= H.gunneryOverheat.rank ? H.gunneryOverheat.seconds : H.overheat) + cap / cool;
    const managed = cool / (cool + hps * rate), overheat = burst / (burst + downtime);
    return { share: Math.max(managed, overheat), way: overheat > managed ? 'overheat' : 'managed', heatPerShot: hps, shots: Math.floor(cap / hps), burst, downtime };
  }

  // One gun: its numbers with the Plexus and its innate bonus. gun: the table's record; innate: { tag, roll } | null.
  // Returns { name, kind, perShot (before crits), critChance, critMult, avgHit (crits averaged), fireRate, dps, status,
  // heatShots (shots before it overheats, turrets only), bonus: text, (s59) fire: firing(), sustainedDps, munitions } .
  // opts: { heat (railjack.json heat), gunnery (the Gunnery Intrinsic rank) }.
  function gunStats(gun, innate, bonus, opts) {
    if (!gun) return null;
    const B = bonus || {}, turret = gun.kind === 'turret', O = opts || {};
    const base = Object.values(gun.damage || {}).reduce((s, v) => s + num(v), 0) * Math.max(1, num(gun.multishot) || 1);
    const iv = innate ? within(INNATE, innate.roll) : 0, dmgUp = innate && innate.tag === 'InnateDamage' ? iv : 0, rateUp = innate && innate.tag === 'InnateFireRate' ? iv : 0;
    // (s59) The forward artillery (kind 'artillery', the Tunguska Cannon) takes neither the turret nor the ordnance lines.
    const perShot = base * (1 + dmgUp) * (1 + (turret ? num(B.turretDamage) : gun.kind === 'ordnance' ? num(B.ordnanceDamage) : 0));
    const critChance = num(gun.crit) * (1 + (turret ? num(B.turretCrit) : 0)), critMult = num(gun.critMult) * (1 + (turret ? num(B.turretCritDamage) : 0));
    const avgHit = perShot * (1 + critChance * Math.max(0, critMult - 1));   // crits above 100% go up in tiers: still linear
    const fireRate = num(gun.fireRate) * (1 + rateUp);
    const fire = firing(Object.assign({}, gun, { fireRate }), O.heat, O.gunnery), dps = avgHit * fireRate;
    return { name: gun.name, kind: gun.kind, perShot, critChance, critMult, avgHit, fireRate, dps, status: num(gun.status),
      heatShots: turret && num(gun.heatPerShot) > 0 && !(fire && fire.way === 'reload') ? (fire && fire.shots != null ? fire.shots : Math.floor(num(gun.heatCap) / num(gun.heatPerShot))) : null,
      fire, sustainedDps: fire ? dps * fire.share : null, munitions: gun.kind === 'ordnance' && num(gun.munitions) > 0 ? num(gun.munitions) : null, charges: num(gun.charges) > 0 ? num(gun.charges) : null,
      bonus: innate ? '+' + Math.round(iv * 1000) / 10 + '% ' + (innate.tag === 'InnateDamage' ? 'damage' : 'fire rate') : '' };
  }

  // (s59) The Railjack's enemies in the wiki's enemy table: those met in free space (TileSets "Free Space"), by name.
  function spaceEnemies(enemies) {
    return Object.entries(enemies || {}).filter(([, e]) => e && e.General && (e.General.TileSets || []).includes('Free Space') && num(e.Stats && e.Stats.Health) > 0)
      .map(([name]) => name).sort((a, b) => a.localeCompare(b));
  }

  // (s59) A gun against an enemy (already at its level: PantheonWeapon.scaleEnemy), the way a Warframe's gun is worked
  // out (PantheonWeapon.versusTarget: weaknesses, armour, shields). g: gunStats; gun: the table's record. Returns
  // { healthDps, perShotToHealth, ttk (s; firing all the time while it lasts a burst, else at the sustained rate),
  //   sustained (bool) } or null.
  function versusEnemy(g, gun, target, damageTypes, W) {
    if (!g || !gun || !target || !W || typeof W.versusTarget !== 'function') return null;
    const types = gun.damage || {}, sum = Object.values(types).reduce((s, v) => s + num(v), 0), ms = Math.max(1, num(gun.multishot) || 1);
    if (!(sum > 0) || !(g.perShot > 0)) return null;
    const k = g.perShot / (sum * ms), perType = {};
    for (const [t, v] of Object.entries(types)) perType[t] = num(v) * k;
    const run = rate => W.versusTarget({ perType, multishot: ms, avgCrit: g.avgHit / g.perShot, fireRate: rate, factions: {} }, target, damageTypes, 0);
    const burst = run(g.fireRate);
    const lasts = g.fire && g.fire.burst != null ? g.fire.burst : Infinity;
    if (burst.ttk <= lasts || !g.fire || g.fire.share >= 1) return { healthDps: burst.healthDps, perShotToHealth: burst.perShotToHealth, ttk: burst.ttk, sustained: false };
    const sus = run(g.fireRate * g.fire.share);
    return { healthDps: sus.healthDps, perShotToHealth: burst.perShotToHealth, ttk: sus.ttk, sustained: true };
  }

  // The whole ship. o: { table, parts: { shield, engines, plating } (each a part as partStats takes, or null for the
  // bare ship's), plexusLines: [text], guns: { pilot, ordnance, port, starboard } each { type, innate } }.
  // Returns { hull, armor, shield, recharge (% of the shields a second), delay (s), speed (m/s), boost (x), boostSpeed,
  // parts: { kind: stats }, guns: { seat: gunStats }, counted: bonus, words: [plexus lines not counted] }.
  function ship(o) {
    const c = o || {}, T = c.table || {}, base = T.base || { hull: 1050, armor: 650, shield: 1000, recharge: 5, delay: 5, speed: 150, boost: 1.25 };
    const p = c.parts || {}, sh = partStats(T, 'shield', p.shield), en = partStats(T, 'engines', p.engines), pl = partStats(T, 'plating', p.plating);
    const { bonus, words } = plexusBonuses(c.plexusLines);
    const hull = (pl ? pl.hull : base.hull) * (1 + num(bonus.hull)), armor = (pl ? pl.armor : base.armor) * (1 + num(bonus.armor));
    const shield = (sh ? sh.shield : base.shield) * (1 + num(bonus.shield)), recharge = (sh ? sh.recharge : base.recharge) * (1 + num(bonus.recharge));
    const delay = Math.max(0, base.delay - (sh ? num(sh.delayCut) : 0));
    const speed = (base.speed + (en ? num(en.speed) : 0)) * (1 + num(bonus.speed)), boost = (base.boost + (en ? num(en.boost) : 0)) * (1 + num(bonus.boost));
    const guns = {};
    for (const [seat, g] of Object.entries(c.guns || {})) { const rec = g && T.guns ? T.guns[g.type] : null; if (rec) guns[seat] = gunStats(rec, g.innate, bonus, { heat: T.heat, gunnery: c.gunnery }); }
    // (s59) Every Railjack has the forward artillery (the Tunguska Cannon): its numbers go along under `artillery`.
    const art = Object.values(T.guns || {}).find(g => g && g.kind === 'artillery');
    const artillery = art ? gunStats(art, null, bonus, { heat: T.heat, gunnery: c.gunnery }) : null;
    return { hull, armor, shield, recharge, delay, speed, boost, boostSpeed: speed * boost, parts: { shield: sh, engines: en, plating: pl }, guns, artillery, counted: bonus, words };
  }

  const api = { INNATE, PART_TAGS, HEAT, within, partStats, plexusBonuses, firing, gunStats, spaceEnemies, versusEnemy, ship };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRailship = api;
})(typeof window !== 'undefined' ? window : globalThis);
