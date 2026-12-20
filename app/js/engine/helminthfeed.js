// Pantheon engine: what was fed to the Helminth, and how much it wants each resource now (PantheonHelminthFeed, s57).
// The owner: "Pantheon should be able to deduce the wanted value of a resource. Default should be wanted, and then it
// should detect if an excretion went up, which one did, and what corresponding resource went down (also checking it
// went down in the correct amount for it to be a feeding). This should be checked against other resource consumption
// activities, such as the foundry or vendors. ... Also account that the same save update may include excretions spent
// on installing a helminth ability, and invigoration, or uninstalling an archon shard."
// The rules (WARFRAME Wiki, Helminth: Secretions; app/data/wiki/helminth-feed.json): one feed takes a set amount of a
// resource and gives 3-30% of its secretion by the Helminth's appetite for it (twice that for the doubles), anything past
// 100% is lost; feeding a resource lowers its appetite, which comes back with time (24 hours from red to neutral,
// another 24 to green). Pure: no page.
'use strict';

(function (global) {
  const SHARE = { liked: 30, neutral: 15, disliked: 3 };
  const FEED_ORDER = ['Oxides', 'Calx', 'Biotics', 'Synthetics', 'Pheromones', 'Bile'];
  // The secretion a shard's colour uses when taken out (the game's question, s57; the wiki for Topaz and Violet), by the
  // file's colour codes; "_MYTHIC" (Tauforged) costs 30%, else 15%.
  const SHARD_SECRETION = { ACC_RED: 'Oxides', ACC_YELLOW: 'Bile', ACC_BLUE: 'Synthetics', ACC_GREEN: 'Biotics', ACC_ORANGE: 'Pheromones', ACC_PURPLE: 'Calx' };
  // How much one feed lowers the appetite: not on the wiki. Taken as one step (green to no arrow, no arrow to red), 15%
  // a feed; a feed measured later shows the true step and the timers start again from it.
  const DROP = 15;
  const DAY = 86400000;

  function key(name) { return PantheonCodex.nameKey(name); }
  function secretionOf(type) { const k = key(String(type || '').split('/').pop()); return FEED_ORDER.find(s => k.includes(key(s))) || null; }
  const timeOf = r => Number(r && r.sourceTime) || Number(r && r.at) || 0;
  const num = v => (v == null ? null : Number(v) || 0);

  // detect(log, ctx) -> { feedings, sentient, excluded, unexplained }, oldest first.
  //   log: the helper's feedings.json ([{ at, sourceTime, known, changes: { "kind|id": [old, new] }, invigorated }]):
  //        every import where a secretion changed.
  //   ctx: { table (helminth-feed.json), nameOf(type) -> the item's name, recipes (Map blueprint -> [{ ItemType,
  //        ItemCount }]), wares ([{ cost, currency (a name), ids }]: vendor offers priced in a resource) }.
  // A resource is fed when, after what the foundry builds started and vendor purchases in the same window used, it went
  // down by a whole number of its feeds, and its secretion's change agrees: the secretion's rise plus what was spent from
  // it in the window (a shard taken out: exactly 15% or 30%; an ability infused or an invigoration: an unknown share of
  // two secretions) lies between the least and the most those feeds can give (3% and 30% a feed, twice for the
  // doubles; a secretion that reached 100% may have lost some). When the secretions cannot agree, the drops are not taken
  // as feedings, fewest feeds first. feedings: [{ at, resource, key, type, secretion, feeds, weight (2 for a double),
  // share (the average percent a single-weight feed gave, when it can be told: one resource for that secretion, nothing
  // else spent, below 100%), low (the least it can have been) }].
  function detect(log, ctx) {
    const c = ctx || {}, table = c.table || {}, nameOf = typeof c.nameOf === 'function' ? c.nameOf : (t => String(t || '').split('/').pop());
    const byKey = new Map();
    for (const [s, list] of Object.entries(table.secretions || {})) for (const r of list || []) byKey.set(key(r.name), { secretion: s, amount: Number(r.amount) || 0, weight: r.double ? 2 : 1, name: r.name });
    const sentientBy = new Map((table.sentient || []).map(r => [key(r.name), { amount: Number(r.amount) || 0, name: r.name }]));
    const recipes = c.recipes instanceof Map ? c.recipes : new Map();
    const wares = (c.wares || []).filter(w => w && w.cost > 0 && w.currency && Array.isArray(w.ids));
    const out = { feedings: [], sentient: [], excluded: [], unexplained: [] };
    const records = (log || []).filter(r => r && r.changes && typeof r.changes === 'object').slice().sort((a, b) => timeOf(a) - timeOf(b));
    for (const r of records) {
      const at = timeOf(r), ch = r.changes;
      // the secretions' changes, in percent
      const sec = new Map();
      for (const [k, pair] of Object.entries(ch)) {
        if (!k.startsWith('helminth|') || k === 'helminth|InvigorationsApplied' || !Array.isArray(pair) || pair[0] == null) continue;
        const s = secretionOf(k.slice(9)); if (!s) continue;
        sec.set(s, { before: num(pair[0]) / 10, after: num(pair[1]) / 10, delta: (num(pair[1]) - num(pair[0])) / 10 });
      }
      if (!sec.size) continue;
      // what was spent from the secretions besides: shards taken out (exact), abilities infused and invigorations (not)
      const spent = new Map();
      let unknownSpend = false;
      for (const [k, pair] of Object.entries(ch)) {
        if (!Array.isArray(pair)) continue;
        const o = num(pair[0]), n = num(pair[1]);
        if (k.startsWith('shard|') && r.known && o > n) {
          const colour = k.split('|').pop(), s = SHARD_SECRETION[colour.replace(/_MYTHIC$/, '')];
          if (s) spent.set(s, (spent.get(s) || 0) + (o - n) * (/_MYTHIC$/.test(colour) ? 30 : 15));
        }
        if (k.startsWith('hability|') && r.known && o !== n) unknownSpend = true;
        if (k === 'helminth|InvigorationsApplied' && o != null && n !== o) unknownSpend = true;
      }
      if (r.invigorated && Object.keys(r.invigorated).length) unknownSpend = true;
      // A record whose previous import did not hold the shard, infusion and foundry keys (`known` false: the first one
      // after the feeding log began) cannot show a shard taken out or an ability infused: something may have been
      // spent, so a feed there gives only a lower bound (seen on the owner's first record, s57: shards taken out and
      // feeds in one window read as feeds of 15%).
      if (!r.known) unknownSpend = true;
      // each resource's fall, less what the foundry builds started and vendor purchases in this window used
      const fell = new Map(), rose = new Map();
      for (const [k, pair] of Object.entries(ch)) {
        if (!Array.isArray(pair) || pair[0] == null) continue;
        const [list, id] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
        const d = num(pair[1]) - num(pair[0]);
        if (list === 'MiscItems' && d < 0) fell.set(id, -d);
        if (['MiscItems', 'Recipes', 'RawUpgrades', 'Consumables'].includes(list) && d > 0) rose.set(id, d);
      }
      const used = new Map(), why = new Map();
      const use = (type, n, reason) => { used.set(type, (used.get(type) || 0) + n); why.set(type, (why.get(type) || []).concat(reason)); };
      for (const [k, pair] of Object.entries(ch)) {
        if (!k.startsWith('pending|') || !r.known || !Array.isArray(pair)) continue;
        const started = num(pair[1]) - num(pair[0]); if (started <= 0) continue;
        for (const i of recipes.get(k.slice(8)) || []) if (i && i.ItemType) use(i.ItemType, (Number(i.ItemCount) || 0) * started, 'the foundry');
      }
      for (const [type] of fell) {
        const name = key(nameOf(type));
        for (const w of wares) {
          if (key(w.currency) !== name) continue;
          const bought = w.ids.reduce((m, id) => Math.max(m, rose.get(id) || 0), 0);
          if (bought > 0) use(type, w.cost * bought, 'a vendor');
        }
      }
      // the drops that are whole numbers of feeds
      const cands = [];
      for (const [type, d] of fell) {
        const name = nameOf(type), k = key(name), left = d - (used.get(type) || 0);
        const f = byKey.get(k), sn = sentientBy.get(k);
        if (left <= 0) continue;
        if (sn) { if (left % sn.amount === 0) out.sentient.push({ at, resource: sn.name, key: k, feeds: left / sn.amount }); continue; }
        if (!f || !f.amount) continue;
        if (left % f.amount !== 0) { out.excluded.push({ at, resource: f.name, fell: d, reason: 'not a whole number of feeds' + (why.has(type) ? ' after ' + [...new Set(why.get(type))].join(' and ') : '') }); continue; }
        cands.push({ type, name: f.name, key: k, secretion: f.secretion, feeds: left / f.amount, weight: f.weight });
      }
      // each secretion's change must agree with its feeds
      for (const s of FEED_ORDER) {
        const st = sec.get(s);
        let list = cands.filter(x => x.secretion === s);
        if (!st) { for (const x of list) out.excluded.push({ at, resource: x.name, fell: x.feeds, reason: 'its secretion did not change' }); continue; }
        const gain = st.delta + (spent.get(s) || 0), capped = st.after >= 99.95, lowerOnly = capped || unknownSpend;
        const fits = l => { const w = l.reduce((m, x) => m + x.feeds * x.weight, 0); return gain <= SHARE.liked * w + 0.1 && (lowerOnly || gain >= SHARE.disliked * w - 0.1); };
        list.sort((a, b) => b.feeds * b.weight - a.feeds * a.weight);
        while (list.length && !fits(list)) { const x = list.pop(); out.excluded.push({ at, resource: x.name, fell: x.feeds, reason: 'the ' + s + ' change does not agree' }); }
        if (!list.length) { if (gain > 0.05 && !unknownSpend) out.unexplained.push({ at, secretion: s, rise: Math.round(gain * 10) / 10 }); continue; }
        const w = list.reduce((m, x) => m + x.feeds * x.weight, 0);
        for (const x of list) {
          const exact = list.length === 1 && !lowerOnly;
          out.feedings.push({ at, resource: x.name, key: x.key, type: x.type, secretion: s, feeds: x.feeds, weight: x.weight,
            share: exact ? Math.round(gain / w * 10) / 10 : null, low: list.length === 1 ? Math.max(SHARE.disliked, Math.round(gain / w * 10) / 10) : SHARE.disliked });
        }
      }
    }
    return out;
  }

  // The appetite in three steps, as the game's arrows show it: 0 red (3% a feed), 1 no arrow (15%), 2 green (30%).
  // (s57, the owner: "if it accurately detects a wanted value going down for a resource, set a 24hr timer that makes
  // the wanted value go back up after that interval.") A feeding Pantheon found lowers the resource a step per feed, and
  // starts a 24-hour timer; each time it runs out the resource goes a step back up and, short of green, the next 24
  // hours start (the wiki: 24 hours from red to neutral, another 24 to green).
  const STEPS = ['disliked', 'neutral', 'liked'];
  const levelOf = share => (share >= 22.5 ? 2 : share >= 9 ? 1 : 0);
  function stateOf(share) { return STEPS[levelOf(share)]; }
  function levelAt(v, t) { return Math.min(2, v.level + Math.max(0, Math.floor((t - v.at) / DAY))); }

  // appetite(found, now) -> Map key -> { share (percent a single-weight feed gives now), state, lastFed, upAt (when it
  // next goes a step up; null at green), how: 'deduced' }. found: detect()'s result. A resource never found fed is
  // not listed (wanted). A feed measured to give a share shows the step it was at; else the step the timers say. A
  // Sentient feed lifts the least wanted resource a step, up to no arrow (wiki: half the gauge, until neutral).
  function appetite(found, now) {
    const f = found || {}, events = [];
    for (const x of f.feedings || []) events.push({ at: x.at, kind: 'feed', x });
    for (const x of f.sentient || []) events.push({ at: x.at, kind: 'sentient', x });
    events.sort((a, b) => a.at - b.at);
    const st = new Map();   // key -> { level, at (the timer's start), lastFed }
    for (const e of events) {
      if (e.kind === 'feed') {
        const x = e.x, had = st.get(x.key);
        // the first of the feeds gave about the average plus half a step for each later one
        const before = x.share != null ? levelOf(Math.min(SHARE.liked, x.share + DROP * (x.feeds - 1) / 2)) : had ? levelAt(had, e.at) : 2;
        st.set(x.key, { level: Math.max(0, before - x.feeds), at: e.at, lastFed: e.at });
      } else {
        for (let i = 0; i < e.x.feeds; i++) {
          let worst = null, low = 3;
          for (const [k, v] of st) { const l = levelAt(v, e.at); if (l < low) { low = l; worst = k; } }
          if (!worst || low >= 1) break;
          st.set(worst, { level: 1, at: e.at, lastFed: st.get(worst).lastFed });
        }
      }
    }
    const out = new Map(), t = Number(now) || 0;
    for (const [k, v] of st) {
      const level = levelAt(v, t), state = STEPS[level];
      if (level >= 2) continue;   // back to green: wanted, as if never fed
      out.set(k, { share: SHARE[state], state, lastFed: v.lastFed, upAt: v.at + (Math.max(0, Math.floor((t - v.at) / DAY)) + 1) * DAY, how: 'deduced' });
    }
    return out;
  }

  const api = { SHARE, DROP, SHARD_SECRETION, key, detect, stateOf, appetite };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonHelminthFeed = api;
})(typeof window !== 'undefined' ? window : globalThis);
