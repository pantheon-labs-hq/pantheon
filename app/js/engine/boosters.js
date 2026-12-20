// Active boosters (PantheonBoosters, session s47; the owner: "events plus manual"). Pure: no page, no clock of its own.
// Three sources. Event boosters for everyone come from the world state's GlobalUpgrades, which the helper's world view
// passes on as world.boosters ({ type, value, from, to }, times in unix ms). (s57) The player's own boosters and Relay
// blessings come from the account copy's Boosters list (buildAccount's `boosters`; s46 had missed it). And a booster
// entered by hand (which kind, how long) covers one started since AlecaFrame last read the account: kept as
// { kind, from, to } in the helper's settings file and dropped once it has run out.
// The kinds and what each does: the wiki's booster pages (read 2026-11-27). The world state's codes: WFCD
// warframe-worldstate-data, data/upgradeTypes.json (read 2026-11-27), plus GAMEPLAY_PICKUP_RATE as Kairos already
// names it. The pictures are the market's own booster items in DE's picture list.
'use strict';

(function () {
  const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const STORE = '/Lotus/Types/StoreItems/Boosters/';
  // id: Pantheon's word for the kind (what the settings file holds). codes: the world state's UpgradeType values that
  // are this kind of boost. short: the two letters drawn when the picture cannot be had.
  // (s57) icon: the game's own symbol for a running booster, shipped in the core set (the wiki's booster pages' icons,
  // tools/data/update_core_symbols.py); `picture` (the market's item) stays as the fallback. type: the account's
  // Boosters entry. how: how it works, from its wiki page (read 2026-12-04).
  const ICONS = '/img/core/';
  const KINDS = [
    { id: 'affinity', name: 'Affinity Booster', gives: 'Double affinity', short: 'Af', picture: STORE + 'AffinityBooster3DayStoreItem', icon: ICONS + 'booster-affinity.png', type: 'AffinityBooster', codes: ['GAMEPLAY_KILL_XP_AMOUNT'],
      how: 'Doubles the affinity from kills, pickups and mission rewards.' },
    { id: 'credit', name: 'Credit Booster', gives: 'Double credits', short: 'Cr', picture: STORE + 'CreditBooster3DayStoreItem', icon: ICONS + 'booster-credit.png', type: 'CreditBooster', codes: ['GAMEPLAY_MONEY_REWARD_AMOUNT', 'GAMEPLAY_MONEY_PICKUP_AMOUNT'],
      how: 'Doubles the credits from pickups, caches and mission rewards. It must still be running when the mission ends.' },
    { id: 'resource', name: 'Resource Booster', gives: 'Double resources picked up', short: 'Re', picture: STORE + 'ResourceAmount3DayStoreItem', icon: ICONS + 'booster-resource.png', type: 'ResourceAmountBooster', codes: ['GAMEPLAY_PICKUP_AMOUNT'],
      how: 'Doubles the resources from most pickups, fishing and mining; not resources given as mission rewards.' },
    { id: 'resourceChance', name: 'Resource Drop Chance Booster', gives: 'Double resource drop chance', short: 'Rd', picture: STORE + 'ResourceDropChance3DayStoreItem', icon: ICONS + 'booster-resourcechance.png', type: 'ResourceDropChanceBooster', codes: ['GAMEPLAY_PICKUP_RATE'],
      how: 'Doubles the chance that enemies and containers drop resources (never past 100%).' },
    { id: 'modChance', name: 'Mod Drop Chance Booster', gives: 'Double chance of mod, Endo and arcane drops', short: 'Md', picture: STORE + 'ModDropChanceBooster3DayStoreItem', icon: ICONS + 'booster-modchance.png', type: 'ModDropChanceBooster', codes: [],
      how: 'Doubles the chance that enemies drop mods, Endo and arcanes; not mission reward tables.' }
  ];
  // (s57) The Relay blessings a Mastery Rank 30 player gives at the True Master's Font: 25% more for 3 hours, for
  // everyone in that relay; given again, a blessing starts its 3 hours over (it does not add up as a booster does).
  // The wiki's True Master's Font page (read 2026-12-04); the account's Boosters entry names them; the icons are the
  // game's (the wiki's MasteryRankBlessing files).
  const BLESSINGS = [
    { id: 'affinity', name: 'Affinity Blessing', gives: '25% more affinity', short: 'Af', icon: ICONS + 'blessing-affinity.png', type: 'AffinityBlessing',
      how: 'Adds to the Lohk Surge\'s affinity and multiplies with an Affinity Booster.' },
    { id: 'credit', name: 'Credits Blessing', gives: '25% more credits', short: 'Cr', icon: ICONS + 'blessing-credit.png', type: 'CreditBlessing',
      how: 'Adds to Chroma\'s Effigy and the Retriever mods in the mission, and multiplies again at its end.' },
    { id: 'resourceChance', name: 'Resource Drop Chance Blessing', gives: '25% more resource drop chance', short: 'Rd', icon: ICONS + 'blessing-resourcechance.png', type: 'ResourceDropChanceBlessing',
      how: 'Adds to the Steel Path\'s 100% more resource drop chance (125% with both).' },
    { id: 'damage', name: 'Damage Blessing', gives: '25% more damage', short: 'Dm', icon: ICONS + 'blessing-damage.png', type: 'DamageBlessing',
      how: 'Adds to faction damage bonuses such as Roar and the Bane mods; weapons and abilities.' },
    { id: 'health', name: 'Health Blessing', gives: '25% more health', short: 'He', icon: ICONS + 'blessing-health.png', type: 'HealthBlessing',
      how: 'Adds to health mods such as Vitality.' },
    { id: 'shield', name: 'Shield Blessing', gives: '25% more shields', short: 'Sh', icon: ICONS + 'blessing-shield.png', type: 'ShieldBlessing',
      how: 'Adds to shield mods such as Redirection.' },
    { id: 'narin', name: 'Iceblade of Narin Blessing', gives: 'Melee hits add 3 Cold status effects', short: 'Nr', icon: ICONS + 'blessing-narin.png', type: 'NarinBlessing',
      how: 'Given only at the Yuvan Peak relay. Each melee hit adds 3 Cold status effects that deal no damage, and melee breaks Entropic Eximus orbs.' }
  ];
  const BOOSTER_PATH = /^\/Lotus\/Types\/Boosters\//;
  // What an event's code boosts, in the words of a sentence ("Double affinity"). (s57) The same words as Kairos's
  // BOOSTER table (app/js/engine/kairos.js), so a booster reads alike on every page.
  const EVENT_WORDS = { GAMEPLAY_KILL_XP_AMOUNT: 'affinity', GAMEPLAY_MONEY_REWARD_AMOUNT: 'credits from missions', GAMEPLAY_MONEY_PICKUP_AMOUNT: 'credits picked up', GAMEPLAY_PICKUP_AMOUNT: 'resources picked up', GAMEPLAY_PICKUP_RATE: 'resource drop chance' };
  const MAX_OWN = 10;              // the settings file holds at most this many (there are five kinds)
  const MAX_LENGTH = 400 * DAY;    // the longest a booster entered by hand may run (a 90-day pack several times over)

  function kind(id) { return KINDS.find(k => k.id === id) || null; }
  function kindOfCode(code) { return KINDS.find(k => k.codes.includes(code)) || null; }

  // One stored booster of the player's own, checked: { kind, from, to } or null.
  function cleanOne(b) {
    if (!b || typeof b !== 'object' || !kind(b.kind)) return null;
    const from = Number(b.from), to = Number(b.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from || to - from > MAX_LENGTH) return null;
    return { kind: b.kind, from: Math.round(from), to: Math.round(to) };
  }
  // The player's own boosters that are still running at `now`: bad entries and ended ones dropped, one per kind (the
  // one that ends last), in the order of KINDS.
  function clean(list, now) {
    const best = {};
    for (const raw of Array.isArray(list) ? list : []) {
      const b = cleanOne(raw);
      if (!b || b.to <= now) continue;
      if (!best[b.kind] || b.to > best[b.kind].to) best[b.kind] = b;
    }
    return KINDS.map(k => best[k.id]).filter(Boolean).slice(0, MAX_OWN);
  }
  // True when cleaning at `now` would change what is stored (something ran out or was bad): time to save again.
  function stale(list, now) { return JSON.stringify(clean(list, now)) !== JSON.stringify(Array.isArray(list) ? list : []); }

  // The player started a booster of this kind for lengthMs. The game adds the time of a second booster of the same
  // kind to the first (the wiki: "cumulative"), so a running one is extended; else it runs from now. Returns the new
  // list, or null when the kind or the length is not usable.
  function add(list, kindId, lengthMs, now) {
    const length = Number(lengthMs);
    if (!kind(kindId) || !Number.isFinite(length) || length < MIN || length > MAX_LENGTH) return null;
    const kept = clean(list, now);
    const running = kept.find(b => b.kind === kindId);
    const from = running ? running.from : now;
    const to = Math.min((running ? running.to : now) + Math.round(length), from + MAX_LENGTH);
    return clean(kept.filter(b => b.kind !== kindId).concat([{ kind: kindId, from, to }]), now);
  }
  function remove(list, kindId, now) { return clean(list, now).filter(b => b.kind !== kindId); }

  // A length typed as a number and a unit ('minutes', 'hours', 'days') in ms; 0 when it is not a usable length.
  function lengthMs(amount, unit) {
    const n = Number(String(amount == null ? '' : amount).replace(',', '.'));
    const per = { minutes: MIN, hours: HOUR, days: DAY }[unit];
    if (!per || !Number.isFinite(n) || n <= 0) return 0;
    const ms = Math.round(n * per);
    return ms >= MIN && ms <= MAX_LENGTH ? ms : 0;
  }

  function multiplierWord(value) {
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0 || v === 1) return 'Boosted';
    if (v === 2) return 'Double';
    if (v === 3) return 'Triple';
    return 'x' + (Math.round(v * 100) / 100);
  }
  function plainCode(code) {
    return String(code || '').replace(/^GAMEPLAY_/, '').toLowerCase().replace(/_/g, ' ');
  }

  // The event boosters of the world view that are running at `now`. An entry with no end time (0) counts as running
  // with no time left known; one that has not begun or has ended is left out.
  function fromWorld(world, now) {
    const out = [];
    for (const b of (world && Array.isArray(world.boosters)) ? world.boosters : []) {
      if (!b || typeof b.type !== 'string' || !b.type) continue;
      const from = Number(b.from) || 0, to = Number(b.to) || 0;
      if (from > now || (to > 0 && to <= now)) continue;
      const k = kindOfCode(b.type);
      out.push({ source: 'event', blessing: false, kind: k ? k.id : '', code: b.type, name: multiplierWord(b.value) + ' ' + (EVENT_WORDS[b.type] || plainCode(b.type)),
        gives: 'An event: on for everyone', how: k ? k.how : '', icon: k ? k.icon : null, picture: k ? k.picture : null, short: k ? k.short : 'Ev', value: Number(b.value) || 0, from, to, left: to > 0 ? to - now : null });
    }
    return out;
  }

  // (s57) The account's own boosters and blessings that are running at `now`, from buildAccount's `boosters`
  // ([{ type, to }]; the game keeps one entry per kind, also after it has run out). A type Pantheon does not know
  // still shows, in plain words, marked a blessing when its name says so.
  function fromAccount(list, now) {
    const out = [];
    for (const b of Array.isArray(list) ? list : []) {
      if (!b || typeof b.type !== 'string' || !BOOSTER_PATH.test(b.type)) continue;
      const to = Number(b.to) || 0;
      if (!(to > now)) continue;
      const tail = b.type.replace(BOOSTER_PATH, '');
      const blessing = /Blessing$/.test(tail);
      const k = (blessing ? BLESSINGS : KINDS).find(x => x.type === tail) || null;
      const words = tail.replace(/([a-z])([A-Z])/g, '$1 $2');
      out.push({ source: 'account', blessing, kind: k ? k.id : '', code: b.type, name: k ? k.name : words, gives: k ? k.gives : (blessing ? 'A Relay blessing' : 'A booster'),
        how: k ? k.how : '', icon: k ? k.icon : null, picture: k && k.picture ? k.picture : null, short: k ? k.short : (blessing ? 'Bl' : 'Bo'),
        value: blessing ? 1.25 : 2, from: 0, to, left: to - now });
    }
    return out;
  }

  // Everything running at `now`: the events' boosters, the account's boosters and blessings, and the ones entered by
  // hand, the one that ends first on top (an event with no known end last). A booster entered by hand is left out
  // when the account shows the same kind running as long or longer (the account copy is the game's own word; one
  // entered by hand covers a booster started since AlecaFrame last read the account).
  // Each: { source: 'event' | 'account' | 'own', blessing, kind, name, gives, how, icon, picture, short, from, to, left }.
  function active(world, own, now, account) {
    const fromGame = fromAccount(account, now);
    const mine = clean(own, now).filter(b => !fromGame.some(a => !a.blessing && a.kind === b.kind && a.to >= b.to)).map(b => {
      const k = kind(b.kind);
      return { source: 'own', blessing: false, kind: k.id, code: '', name: k.name, gives: k.gives, how: k.how, icon: k.icon, picture: k.picture, short: k.short, value: 2, from: b.from, to: b.to, left: b.to - now };
    });
    const all = fromWorld(world, now).concat(fromGame, mine);
    all.sort((a, b) => (a.left == null ? Infinity : a.left) - (b.left == null ? Infinity : b.left));
    return all;
  }

  // What the header shows at a glance: how many are running, how many of each source, the one ending first, and a
  // sentence for a screen reader and the hover text.
  function summary(list) {
    const rows = Array.isArray(list) ? list : [];
    const events = rows.filter(r => r.source === 'event').length, own = rows.length - events;
    const blessings = rows.filter(r => r.blessing).length, boosters = rows.length - blessings;
    const first = rows.find(r => r.left != null) || rows[0] || null;
    let text = 'No boosters running';
    if (rows.length) {
      const count = (n, one) => n === 1 ? '1 ' + one : n + ' ' + one + 's';
      text = [boosters ? count(boosters, 'booster') : '', blessings ? count(blessings, 'blessing') : ''].filter(Boolean).join(' and ') + ' running';
      if (first && first.left != null) text += ', ' + PantheonFormat.word(rows.length, '', 'the first ends in ') + leftText(first.left) + PantheonFormat.word(rows.length, ' left', '');
    }
    return { count: rows.length, events, own, blessings, first, text };
  }

  // Time left in words: "12d 4h", "3h 12m", "12m 05s", "45s"; "ended" at or under zero; "" when it is not known.
  // (normalise step 8, 2026-12-19) Written by format.js, as every countdown is: "12 d 4 h", "3 h 12 min", "12 min 05 s".
  function leftText(ms) {
    if (ms == null) return '';
    return ms > 0 ? PantheonFormat.span(ms, { seconds: true }) : 'ended';
  }

  // When the list will next change by itself (a booster ends, or a listed event begins): the page wakes then.
  function nextChange(world, own, now, account) {
    let at = Infinity;
    for (const b of clean(own, now)) at = Math.min(at, b.to);
    for (const b of fromAccount(account, now)) at = Math.min(at, b.to);
    for (const b of (world && Array.isArray(world.boosters)) ? world.boosters : []) {
      if (!b || typeof b.type !== 'string' || !b.type) continue;
      const from = Number(b.from) || 0, to = Number(b.to) || 0;
      if (from > now) at = Math.min(at, from);
      else if (to > now) at = Math.min(at, to);
    }
    return Number.isFinite(at) ? at : 0;
  }

  // (s57, the owner: a logged mission says whether its haul was boosted, and by what) The helper's `boosted` on a
  // mission record ({ known, list: [{ source: 'account' | 'event' | 'own', type, value, whole }] }) in words and
  // symbols. null when the mission was not judged (played before Pantheon kept its booster log); { none: true } when
  // nothing was running. Each row: { name, icon, picture, short, blessing, whole, source }; `whole` false means it
  // ran out (or an event began) during the mission.
  function missionBoosts(boosted) {
    if (!boosted || typeof boosted !== 'object') return null;
    const list = Array.isArray(boosted.list) ? boosted.list : [];
    if (!list.length) return boosted.known ? { none: true, rows: [], text: 'Not boosted' } : null;
    const rows = [];
    for (const b of list) {
      if (!b || typeof b.type !== 'string') continue;
      const whole = b.whole !== false;
      if (b.source === 'event') {
        const k = kindOfCode(b.type);
        rows.push({ source: 'event', name: multiplierWord(b.value) + ' ' + (EVENT_WORDS[b.type] || plainCode(b.type)) + ' (event)', icon: k ? k.icon : null, picture: k ? k.picture : null, short: k ? k.short : 'Ev', blessing: false, whole });
      } else if (b.source === 'own') {
        const k = kind(b.type);
        if (k) rows.push({ source: 'own', name: k.name, icon: k.icon, picture: k.picture, short: k.short, blessing: false, whole });
      } else {
        const r = fromAccount([{ type: b.type, to: 2 }], 1)[0];
        if (r) rows.push({ source: 'account', name: r.name, icon: r.icon, picture: r.picture, short: r.short, blessing: r.blessing, whole });
      }
    }
    // A booster entered by hand that the account also shows is named once.
    const seen = {};
    const out = rows.filter(r => { const key = r.blessing + '|' + r.name; if (seen[key]) return false; seen[key] = true; return true; });
    return { none: false, rows: out, text: 'Boosted: ' + out.map(r => r.name + (r.whole ? '' : ' (part of the mission)')).join(', ') };
  }

  const api = { KINDS, BLESSINGS, fromAccount, missionBoosts, MAX_OWN, MAX_LENGTH, kind, kindOfCode, clean, stale, add, remove, lengthMs, fromWorld, active, summary, leftText, nextChange, multiplierWord };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonBoosters = api;
})();
