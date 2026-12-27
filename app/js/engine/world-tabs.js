// The world state tabs in the header, right of the boosters icon (PantheonWorldTabs, session s47). The owner's list,
// after the game's own row (his pictures of each tab, 2026-11-27), left to right: Events, Quests, Alerts, Steel Path
// incursions, Invasions, Syndicate, Void fissures, Sortie, Archon Hunt.
// Pure: the input is the helper's checked view of the world state (/api/world) and the time; everything that needs
// the game data or the account comes through opts, so this file needs neither:
//   nodeName(code) -> "Rhea (Saturn)"; nodeFaction(code) -> "Grineer"; itemName(id);
//   game: PantheonKairos.fromGame(...) (what the account shows done: the Sortie, the Archon Hunt, incursions);
//   quests: [{ name, state }] the account has not finished (PantheonProgress.quests); null without an account;
//   syndicateName(tag); stance(tag) -> 'friendly', 'neutral' or 'hostile' (the order the syndicates are listed in;
//   a hostile one's missions are not counted); no function when it is not known;
//   nodeMission(code) -> "Spy"; nodeLevel(code) -> [min, max];
//   missions: the account's mission history ([{ node, mode, alert, steelPath, outcome, endedAt }], the EE.log
//   ledger) or null: which of today's incursions, the alerts, the syndicate missions and the Sortie's and the
//   Archon Hunt's missions were done; invasionMine(id) -> { runs, needed, earned, side } (your wins in an invasion);
//   schedule: the helper's /api/schedules ({ arbitrations: [{ from, to, node }], incursions: { from, to, nodes } }),
//   browse.wf's arbitration and Steel Path incursion schedules.
//   arbitrationBonus: { at, node, suit, weapons } the game's log wrote for the Arbitration (s58), or null.
// Each tab: { id, name, count, allDone, note, to, rows }. A row: { text, detail, to, from, done, group, hard, bar,
//   counted } and, where they apply, `arb` ('now' | 'next': an arbitration), `sides` (an invasion's attacker and
//   defender), `stance` (a syndicate mission's syndicate).
//   `to` is when it ends (0: not known), `from` is set only for something that has not begun, `done` is true / false
//   where the account says so and null where nothing is known, `bar` a share from 0 to 1, `group` a heading the row
//   sits under, `hard` a Steel Path fissure. A tab with no rows is left out.
// What neither the public world state nor that schedule holds, so no tab can show it: Kuva and nightmare missions,
// which of today's incursions are done (only how many), a syndicate mission's type, level and standing, a fissure's
// level range.
'use strict';

(function () {
  const TIERS = { VoidT1: 'Lith', VoidT2: 'Meso', VoidT3: 'Neo', VoidT4: 'Axi', VoidT5: 'Requiem', VoidT6: 'Omnia' };
  const BOSS = { SORTIE_BOSS_AMAR: 'Archon Amar', SORTIE_BOSS_NIRA: 'Archon Nira', SORTIE_BOSS_BOREAL: 'Archon Boreal' };
  const SHARD = { SORTIE_BOSS_AMAR: 'Crimson', SORTIE_BOSS_NIRA: 'Amber', SORTIE_BOSS_BOREAL: 'Azure' };
  // The enemy levels of the three missions, as the game shows them (the owner's pictures, 2026-11-27).
  const SORTIE_LEVELS = ['50-60', '65-80', '80-100'];
  const ARCHON_LEVELS = ['130-135', '135-140', '145-150'];
  const PROJECTS = ['Fomorian', 'Razorback Armada'];
  // The reward pools as the game lists them (the owner's pictures of both, 2026-11-27). The Sortie's chances come
  // from the drop tables when they are loaded (o.sortieRewards: DE's own table by way of the drop data); the Archon
  // Hunt's pool is in no drop table Pantheon has, so it has no chances.
  const SORTIE_POOL = [{ name: 'Ayatan Anasa Sculpture', rarity: 'Common' }, { name: 'Riven Mod', rarity: 'Common' }, { name: '3 Day Booster', rarity: 'Uncommon' }, { name: '4,000 Endo', rarity: 'Uncommon' },
    { name: 'Kuva x 6,000', rarity: 'Uncommon' }, { name: 'Exilus Warframe Adapter', rarity: 'Rare' }, { name: 'Forma', rarity: 'Rare' }, { name: 'Orokin Catalyst Blueprint', rarity: 'Rare' },
    { name: 'Orokin Reactor Blueprint', rarity: 'Rare' }, { name: 'Legendary Core', rarity: 'Legendary' }];
  const ARCHON_POOL = [{ name: 'Riven Mod', rarity: 'Common' }, { name: 'Ayatan Anasa Sculpture', rarity: 'Common' }, { name: '3 Day Booster', rarity: 'Uncommon' }, { name: '8,000 Endo', rarity: 'Uncommon' },
    { name: 'Kuva x 12,000', rarity: 'Uncommon' }, { name: 'Exilus Warframe Adapter', rarity: 'Rare' }, { name: 'Forma x 3', rarity: 'Rare' }, { name: 'Orokin Catalyst Blueprint', rarity: 'Rare' },
    { name: 'Orokin Reactor Blueprint', rarity: 'Rare' }, { name: 'Legendary Core', rarity: 'Legendary' }];
  // Which pool entry a reward is, from its name or its game id: "Melee Riven Mod" and ".../RawPistolRandomMod" are
  // both 'riven'. '' when it is none of the pool's kinds.
  const POOL_KEYS = [['riven', /riven|randommod/], ['booster', /booster/], ['endo', /endo|fusionbundle/], ['kuva', /kuva/], ['exilus', /exilus|utilityunlocker/], ['forma', /forma/],
    ['catalyst', /catalyst/], ['reactor', /reactor/], ['core', /legendary/], ['ayatan', /ayatan|anasa|sculpture/], ['shard', /archoncrystal|archon shard/]];
  function poolKey(text) { const t = String(text || '').toLowerCase().replace(/\s+/g, ''); const hit = POOL_KEYS.find(k => k[1].test(t) || k[1].test(String(text || '').toLowerCase())); return hit ? hit[0] : ''; }
  // The Sortie's pool with chances: the drop table's rows put under the game's ten entries (the six Riven kinds and
  // the three boosters each become one entry, their chances added and listed).
  function sortiePool(rewards) {
    const rows = Array.isArray(rewards) ? rewards.filter(r => r && (r.itemName || r.rewardName) && Number(r.chance) > 0) : [];
    if (!rows.length) return SORTIE_POOL;
    return SORTIE_POOL.map(p => {
      const mine = rows.filter(r => poolKey(r.itemName || r.rewardName) === poolKey(p.name));
      if (!mine.length) return p;
      const chance = mine.reduce((s, r) => s + Number(r.chance), 0);
      const parts = mine.length > 1 ? mine.slice().sort((a, b) => b.chance - a.chance).map(r => String(r.itemName || r.rewardName).replace(/ (Riven Mod|Booster)$/, '') + ' ' + r.chance + '%').join(', ') : '';
      return { name: p.name, rarity: p.rarity, chance, parts };
    }).sort((a, b) => (b.chance || 0) - (a.chance || 0));
  }
  // The tabs in the order they are drawn, left to right (the game's).
  const TABS = [
    { id: 'events', name: 'Events' }, { id: 'quests', name: 'Quests' }, { id: 'alerts', name: 'Alerts' },
    { id: 'incursions', name: 'Steel Path incursions' }, { id: 'invasions', name: 'Invasions' }, { id: 'syndicates', name: 'Syndicate' },
    { id: 'fissures', name: 'Void fissures' }, { id: 'sortie', name: 'Sortie' }, { id: 'archon', name: 'Archon Hunt' }
  ];

  // "SORTIE_BOSS_ALAD" -> "Alad"; "MT_HELL_SCRUB" -> "Hell Scrub"; "CeramicDagger" -> "Ceramic Dagger".
  function plain(code, prefix) {
    const s = String(code || '').replace(prefix || /^$/, '');
    if (/^[A-Z0-9_]+$/.test(s)) return s.toLowerCase().split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  }
  // A mission type's name as the game shows it (PantheonKairos.missionType: "MT_INTEL" is Spy), else the code in words.
  // (normalise, 2026-12-19) Mission types and factions are named by the shared vocabulary (PantheonVocab), which
  // PantheonKairos reads too; a code it lacks reads as the code in words.
  const vocabName = (kind, code) => { const V = typeof window !== 'undefined' ? window.PantheonVocab : null, e = V && V.entry(kind, code); return e && e.code === code ? e.name : null; };
  function missionType(code) { const n = vocabName('missionType', String(code || '')); return n != null ? n : plain(code, /^MT_/); }
  // A mission type given as the code's word ("Territory", "Intel"): the game's name for it, else the word.
  // A faction, a Sortie condition and a boss as the game names them (PantheonKairos), else the code in words.
  const K_ = () => (typeof window !== 'undefined' ? window.PantheonKairos : null);
  function factionName(code) { const n = vocabName('faction', String(code || '')); return n != null ? n : plain(code, /^FC_/); }
  function conditionName(code) { const K = K_(); return K && K.sortieCondition ? K.sortieCondition(code) : plain(code, /^SORTIE_MODIFIER_/); }
  function eventName(code) { const K = K_(); return K && K.eventName ? K.eventName(code) : plain(String(code || '').split('/').pop()); }
  function bossOf(code) { const K = K_(); return K && K.bossName ? K.bossName(code) : plain(code, /^SORTIE_BOSS_/); }
  function missionWord(word) { const key = 'MT_' + String(word || '').trim().toUpperCase().replace(/\s+/g, '_'); return vocabName('missionType', key) || word; }
  function running(from, to, now) { return !(Number(from) > now) && !(Number(to) > 0 && Number(to) <= now); }
  function clamp01(x) { return x > 1 ? 1 : x < 0 ? 0 : x; }
  function pct(share) { return (Math.round(share * 1000) / 10) + '%'; }
  function row(text, detail, more) { return Object.assign({ text, detail: detail || '', to: 0, from: 0, done: null, group: '', hard: false, bar: null, counted: true }, more || {}); }
  // How many of the three missions the account shows done: 3 when the task is done, the number in "2 of 3 missions",
  // null when nothing is known.
  function missionsDone(task) {
    if (!task) return null;
    if (task.done) return 3;
    const m = /^(\d) of 3/.exec(task.detail || '');
    return m ? Number(m[1]) : null;
  }

  // How good an arbitration's node is for farming, S (best) to D, anything else F: the Arbitration Goons' tier list
  // (arbi.guide), as browse.wf publishes it (supplemental-data/arbyTiers.js in its repository, MIT; read 2026-11-27).
  const ARBITRATION_TIERS = { S: 'SolNode106 SolNode172 SolNode23 SolNode25 SolNode450 SolNode719', A: 'ClanNode22 ClanNode4 SolNode147 SolNode149', B: 'ClanNode18 ClanNode2 ClanNode24 ClanNode6 ClanNode8 SolNode164 SolNode167 SolNode26 SolNode402 SolNode408 SolNode46 SolNode707', C: 'ClanNode0 SettlementNode11 SolNode122 SolNode125 SolNode17 SolNode195 SolNode211 SolNode212 SolNode22 SolNode224 SolNode412 SolNode42 SolNode72', D: 'ClanNode15 SolNode130 SolNode305 SolNode43 SolNode64 SolNode85' };
  const ARBITRATION_TIER_OF = {};
  for (const [tier, nodes] of Object.entries(ARBITRATION_TIERS)) for (const n of nodes.split(' ')) ARBITRATION_TIER_OF[n] = tier;
  function arbitrationTier(nodeCode) { return ARBITRATION_TIER_OF[nodeCode] || 'F'; }

  function tabs(world, now, opts) {
    const w = world || {}, o = opts || {};
    const node = code => (o.nodeName && o.nodeName(code)) || plain(code);
    const faction = code => (o.nodeFaction && o.nodeFaction(code)) || '';
    const item = id => (o.itemName && o.itemName(id)) || plain(String(id || '').split('/').pop());
    const rewards = list => (list || []).map(r => (r.count > 1 ? Number(r.count).toLocaleString(PantheonFormat.locale()) + ' ' : '') + item(r.item)).join(', ');
    const tasks = (o.game && o.game.tasks) || {};
    const out = {}, notes = {}, ends = {};
    // The mission history (o.missions: the EE.log ledger's records) says what was done since the account was last
    // read: a mission of the right kind (its `mode`, as the game's log names it: "SORTIE", "Archon Hunt", "ALERT")
    // that succeeded on the node inside the thing's own time. null when there is no history.
    const history = Array.isArray(o.missions) ? o.missions : null;
    const wonAt = (code, from, to, test) => !!history && history.some(m => {
      if (!m || m.node !== code || m.outcome !== 'succeeded' || !test(m)) return false;
      const at = Number(m.endedAt || m.startedAt) || 0;
      return at >= (Number(from) || 0) && (!(Number(to) > 0) || at < Number(to));
    });
    const modeIs = re => m => re.test(String(m.mode || ''));

    // Events and operations, seasonal or not, with how far they are.
    out.events = (w.goals || []).filter(g => g && running(g.from, g.to, now)).map(g => {
      const goal = Number(g.goal) || 0, count = Number(g.count) || 0;
      const share = goal > 0 ? clamp01(count / goal) : g.healthPct != null ? clamp01(Number(g.healthPct)) : null;
      const words = share == null ? '' : goal > 0 ? pct(share) + ' done' : pct(share) + ' left';
      return row(eventName(g.desc || g.tag) || 'Event',[g.node ? node(g.node) : '', words, rewards(g.rewards)].filter(Boolean).join(' · '), { to: Number(g.to) || 0, bar: share });
    });

    // Quests the account has not finished, the started ones first.
    out.quests = (o.quests || []).filter(q => q && q.name && q.state !== 'done').slice().sort((a, b) => (a.state === 'started' ? 0 : 1) - (b.state === 'started' ? 0 : 1) || a.name.localeCompare(b.name))
      .map(q => row(q.name, q.state === 'started' ? 'started' : 'not started', { done: false }));

    // The Alerts tab, in the owner's order (2026-11-27): the arbitration on top, Baro Ki'Teer second while he is here
    // or on his way, the alerts last.
    // Arbitrations are not in the world state: this hour's and the next come from browse.wf's schedule (o.schedule).
    // Each carries its node's tier (arbitrationTier) and `arb`: 'now' or 'next'. The page shows one of the two, with
    // a button for the other.
    out.alerts = [];
    const sched = o.schedule || {};
    const schedDown = sched.problem ? ' Not read just now: ' + String(sched.problem) + '. The schedule kept on this PC is shown.' : '';
    const missionAt = code => [(o.nodeMission && o.nodeMission(code)) || '', faction(code)].filter(Boolean).join(' - ');
    const arbs = (sched.arbitrations || []).filter(a => a && a.node && Number(a.to) > now).slice(0, 2);
    // (s58, plan 40 phase 4) The bonus Warframe and weapons, from the game's log (o.arbitrationBonus: { at, node,
    // suit, weapons }), shown on the arbitration it was written for: same node, written while it ran.
    const bonusOf = a => {
      const b = o.arbitrationBonus;
      if (!b || b.node !== a.node || !b.suit || !(Number(b.at) >= Number(a.from) - 3600000 && Number(b.at) < Number(a.to))) return '';
      const nm = id => (o.itemName && o.itemName(id)) || (typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(id) : String(id).split('/').pop());
      const weps = (Array.isArray(b.weapons) ? b.weapons : []).map(nm).filter(Boolean);
      // Each player gets a bonus of their own (the wiki, 2026-12-08; the log wrote other suits for the owner's squad
      // mates), so it is "your" bonus.
      return 'your bonus: ' + nm(b.suit) + (weps.length ? ', ' + weps.join(', ') : '') + ' (from the game log; each player gets their own)';
    };
    arbs.forEach(a => {
      const on = !(Number(a.from) > now);
      out.alerts.push(row((on ? 'Arbitration' : 'Next arbitration') + (missionAt(a.node) ? ': ' + missionAt(a.node) : ''), [node(a.node), 'tier ' + arbitrationTier(a.node) + ' (S best, F worst)', bonusOf(a), 'schedule from browse.wf'].filter(Boolean).join(' · '),
        { to: on ? Number(a.to) : 0, from: on ? 0 : Number(a.from), counted: on, tier: arbitrationTier(a.node), arb: on ? 'now' : 'next' }));
    });
    // Baro Ki'Teer: where he is and how long he stays (counted while he is here).
    if (w.trader && Number(w.trader.to) > now) {
      const here = !(Number(w.trader.from) > now), where = w.trader.node ? node(w.trader.node) || w.trader.node : '';
      out.alerts.push(row('Baro Ki\'Teer', here ? [where, (w.trader.items || []).length + ' things for sale'].filter(Boolean).join(' · ') : 'on his way' + (where ? ' to ' + where : ''),
        { to: here ? Number(w.trader.to) : 0, from: here ? 0 : Number(w.trader.from), counted: here }));
    }
    // The alerts themselves. One you have won (the mission history) is ticked and no longer counted.
    const isAlert = m => !!m.alert || /alert/i.test(String(m.mode || ''));
    for (const a of (w.alerts || []).filter(a => a && running(a.from, a.to, now))) {
      const won = wonAt(a.node, a.from, a.to, isAlert);
      // (wave F [31]) the alert's own levels from the world state, else its node's; a Nightmare alert is said so.
      const lv = Array.isArray(a.levels) && a.levels.length === 2 ? a.levels : (o.nodeLevel ? o.nodeLevel(a.node) : null);
      out.alerts.push(row((a.nightmare ? 'Nightmare: ' : '') + ([missionType(a.type), faction(a.node)].filter(Boolean).join(' - ') || 'Alert') + (lv ? ' (' + lv[0] + '-' + lv[1] + ')' : ''), [node(a.node), rewards(a.rewards) || 'no reward listed'].filter(Boolean).join(' · '),
        { to: Number(a.to) || 0, done: history ? won : null, counted: !won, levels: lv || null, nightmare: !!a.nightmare }));
    }

    // Steel Path incursions: the world state does not list them. Today's six come from browse.wf's schedule (enemy
    // levels are the node's own plus 100); the account says how many of them are done, not which.
    out.incursions = [];
    const inc = sched.incursions && running(sched.incursions.from, sched.incursions.to, now) ? sched.incursions : null;
    if (tasks.incursions) {
      const m = /^(\d+) of (\d+)/.exec(tasks.incursions.detail || ''), n = m ? Number(m[1]) : 0, total = m ? Number(m[2]) : 0;
      out.incursions.push(row('Today\'s incursions', tasks.incursions.detail || '', { done: !!tasks.incursions.done, bar: total > 0 ? clamp01(n / total) : null, counted: false }));
      ends.incursionsLeft = total > 0 ? Math.max(0, total - n) : 0;
    }
    if (inc) {
      // Which of the six are done: the mission history (o.missions: the EE.log ledger's records) is searched for a
      // Steel Path mission on the incursion's node that succeeded inside the incursions' day. The account's own
      // count ("2 of 6") is the check on it: when the history finds as many as the account counts, the rest are
      // not done; when it finds fewer (a mission played before Pantheon read the log, or on another PC), the rest
      // are left unmarked; when it finds more, the account copy is simply older than the history.
      const nodes = (inc.nodes || []).slice(0, 12);
      const m0 = /^(\d+) of (\d+)/.exec((tasks.incursions && tasks.incursions.detail) || ''), counted = m0 ? Number(m0[1]) : null;
      const found = new Set();
      for (const m of history || []) {
        const at = Number(m && (m.endedAt || m.startedAt)) || 0;
        if (m && m.steelPath === true && m.outcome === 'succeeded' && at >= Number(inc.from) && at < Number(inc.to) && nodes.includes(m.node)) found.add(m.node);
      }
      const settled = history && (counted == null ? false : found.size >= counted);
      for (const code of nodes) {
        const lv = o.nodeLevel ? o.nodeLevel(code) : null;
        out.incursions.push(row((missionAt(code) || 'Mission') + (lv ? ' (' + (lv[0] + 100) + '-' + (lv[1] + 100) + ')' : ''), node(code), { counted: false, done: found.has(code) ? true : settled ? false : null }));
      }
      const done = Math.max(found.size, counted == null ? 0 : counted);
      let how = '';
      if (!history) how = tasks.incursions ? ' Your account shows how many are done, not which: the mission history (EE.log reading) would say which.' : '';
      else if (counted != null && found.size < counted) how = ' Your mission history shows ' + found.size + ' of the ' + counted + ' your account counts as done; the rest were played where Pantheon did not see them, so they are not marked.';
      else if (counted != null && found.size > counted) how = ' Your mission history shows ' + found.size + ' done, more than your account copy counts (' + counted + '): the copy is older.';
      else how = ' Ticked from your mission history' + (counted != null ? ', which agrees with your account\'s count.' : '.');
      notes.incursions = 'Schedule from browse.wf.' + how + schedDown;
      ends.incursions = Number(inc.to) || 0;
      if (tasks.incursions || found.size) ends.incursionsLeft = Math.max(0, nodes.length - done);
      else ends.incursionsLeft = nodes.length;
      if (tasks.incursions && found.size > counted) { const r0 = out.incursions[0]; r0.detail = found.size + ' of ' + nodes.length + ' done today (from your mission history)'; r0.bar = clamp01(found.size / nodes.length); r0.done = found.size >= nodes.length; }
    } else if (tasks.incursions) notes.incursions = 'Which missions they are is not known right now.' + (sched.problem ? ' Not read just now: ' + String(sched.problem) + '.' : '');
    // (perf pass 3, 2026-12-18) browse.wf did not answer the last fetch of a schedule: the copy kept on this PC is
    // shown (the schedules are worked out ahead, so an older copy still holds them), and the page says so.
    if (schedDown && arbs.length) notes.alerts = schedDown.trim();

    // Live extras (s48, opt-in: o.extras is the helper's /api/oracle answer, browse.wf's live service): the two
    // missions each side of an invasion asks for, matched to a side by the reward it pays (else by its faction).
    const extras = o.extras && o.extras.setting === 'on' ? o.extras : null;
    const sameItem = (a, b) => PantheonCodex.idOf(a) === PantheonCodex.idOf(b);
    const sideMissions = (v, list, code) => {
      if (!extras) return '';
      const rows = (extras.invasions || []).filter(r => r && r.id === String(v.id || '').toLowerCase());
      const first = (list || [])[0];
      const hit = (first && rows.find(r => (r.pay || []).some(p => sameItem(p.item, first.item)))) || rows.find(r => r.ally === code) || null;
      // (browse.wf gives the code's own word, "Territory" for Interception: the game's name is shown.)
      return hit && (hit.missions || []).length ? hit.missions.map(missionWord).join(', ') : '';
    };
    let invasionMissions = false;
    // Invasions with both sides' share and rewards, then the two construction projects.
    // The attacking faction is the left side and the defending one the right (the owner, 2026-11-27): `sides` holds
    // each with its share, its reward and its missions, for the page to lay out; `detail` says the same in a line.
    // The Infestation is named "Infested", the faction's own name, so it wears its emblem like the others.
    // o.invasionMine(id) -> { runs, needed, earned, side } from the mission history (PantheonAudit.invasionLedger):
    // an invasion whose reward you have earned is ticked and no longer counted.
    const side = code => factionName(code);
    out.invasions = (w.invasions || []).filter(Boolean).map(v => {
      const goal = Number(v.goal) || 0, count = Number(v.count) || 0, infested = v.attacker === 'FC_INFESTATION';
      const att = side(v.attacker), def = side(v.defender);
      const share = goal > 0 ? (infested ? clamp01(-count / goal) : clamp01((1 + count / goal) / 2)) : null;
      const sides = share == null ? att + ' against ' + def : infested ? att + ' ' + pct(1 - share) + ' — ' + pct(share) + ' ' + def : att + ' ' + pct(share) + ' — ' + pct(1 - share) + ' ' + def;
      const both = [infested ? '' : rewards(v.attackerRewards), rewards(v.defenderRewards)].filter(Boolean).join(' or ');
      const ma = infested ? '' : sideMissions(v, v.attackerRewards, v.attacker), md = sideMissions(v, v.defenderRewards, v.defender);
      const forSide = (m, list, name) => (m ? m + ' for ' + (rewards(list) || 'the ' + name) : '');
      const missions = [forSide(ma, v.attackerRewards, att), forSide(md, v.defenderRewards, def)].filter(Boolean).join('; ');
      if (missions) invasionMissions = true;
      const leftShare = share == null ? null : infested ? 1 - share : share;
      let mine = null;
      try { mine = o.invasionMine && v.id ? o.invasionMine(String(v.id).toLowerCase()) || null : null; } catch (e) { mine = null; }
      const earned = !!(mine && mine.earned);
      const you = !mine || !(mine.runs > 0) ? '' : earned ? 'You: reward earned for the ' + (mine.side === 'attacker' ? att : def) + '; it comes by inbox when the invasion ends'
        : 'You: ' + mine.runs + ' of ' + (mine.needed || 3) + ' wins for the ' + (mine.side === 'attacker' ? att : def);
      return row(node(v.node) || 'Invasion', [sides, both, missions ? 'Missions: ' + missions : '', you].filter(Boolean).join(' · '), { bar: leftShare, done: o.invasionMine ? earned : null, counted: !earned, you,
        sides: { attacker: { name: att, share: leftShare, rewards: infested ? '' : rewards(v.attackerRewards), missions: ma },
          defender: { name: def, share: leftShare == null ? null : 1 - leftShare, rewards: rewards(v.defenderRewards), missions: md } } });
    });
    if (invasionMissions) notes.invasions = 'Mission types from browse.wf\'s live service.';
    const projects = (w.projects || []).slice(0, PROJECTS.length).map((p, i) => ({ name: PROJECTS[i], share: clamp01((Number(p) || 0) / 100) }));
    if (out.invasions.length || projects.some(p => p.share > 0)) for (const p of projects) out.invasions.push(row('Construction: ' + p.name, pct(p.share) + ' built', { bar: p.share, counted: false, project: p.name }));   // `project`: the page draws the two on one line, a ring each

    // The syndicates' own missions, in the owner's order (2026-11-27): the syndicates the account stands well with
    // first, the neutral ones next, the hostile ones last (o.stance(tag) -> 'friendly' | 'neutral' | 'hostile';
    // without it all are neutral, in the game's order). A hostile syndicate's missions are listed but not counted.
    // A mission you have won (the mission history) is ticked and no longer counted.
    out.syndicates = [];
    const STANCE = { friendly: 0, neutral: 1, hostile: 2 };
    const stanceOf = tag => { let x = ''; try { x = o.stance ? o.stance(tag) : ''; } catch (e) { x = ''; } return STANCE[x] == null ? 'neutral' : x; };
    const open = (w.syndicates || []).filter(s => s && running(s.from, s.to, now) && (s.nodes || []).length).map((s, i) => ({ s, i, stance: stanceOf(s.tag) }))
      .sort((a, b) => STANCE[a.stance] - STANCE[b.stance] || a.i - b.i);
    const isSyndicate = modeIs(/syndicate/i);
    for (const { s, stance } of open) {
      const name = (o.syndicateName && o.syndicateName(s.tag)) || plain(String(s.tag).replace(/Syndicate$/, ''));
      for (const n of s.nodes) {
        const won = wonAt(n, s.from, s.to, isSyndicate);
        out.syndicates.push(row(node(n), faction(n), { to: Number(s.to) || 0, group: name, stance: o.stance ? stance : '', done: won ? true : null, counted: stance !== 'hostile' && !won }));
      }
    }

    // Live extras: the bounties of the Zariman, the Cavia and the Hex (their challenge and place), under their own headings.
    if (extras && extras.bounties && extras.bounties.bounties && (!(Number(extras.bounties.to) > 0) || Number(extras.bounties.to) > now)) {
      const B = extras.bounties, tailOf = p => String(p || '').split('/').pop();
      const words = p => tailOf(p).replace(/^(Zariman|EntratiLab|Vania)/, '').replace(/Challenge$/, '').replace(/(Very)?(Easy|Medium|Hard)$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
      const HEADS = { ZarimanSyndicate: 'Zariman bounties (the Holdfasts)', EntratiLabSyndicate: 'Sanctum Anatomica bounties (the Cavia)', HexSyndicate: 'H\u00f6llvania bounties (the Hex)' };
      for (const [tag, head] of Object.entries(HEADS)) {
        const group = head + (tag === 'ZarimanSyndicate' && B.zarimanFaction ? ' \u00b7 ' + factionName(B.zarimanFaction) + ' on board' : '');
        for (const b of B.bounties[tag] || []) {
          if (!b || !b.node) continue;
          const ally = b.ally ? tailOf(b.ally).replace(/AllyAgent$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') : '';
          out.syndicates.push(row([(o.nodeMission && o.nodeMission(b.node)) || '', node(b.node)].filter(Boolean).join(' \u00b7 ') || 'Bounty',
            [words(b.challenge) ? 'Challenge: ' + words(b.challenge) : '', ally ? 'with ' + ally : ''].filter(Boolean).join(' \u00b7 '), { to: Number(B.to) || 0, group }));
        }
      }
      if (out.syndicates.some(r => /bounties/.test(r.group || ''))) notes.syndicates = 'Bounties from browse.wf\'s live service.';
    }

    // Void fissures one by one, Lith to Omnia, the ordinary ones and the Steel Path ones apart.
    out.fissures = (w.fissureList || []).filter(f => f && running(f.from, f.to, now)).slice()
      .sort((a, b) => String(a.tier).localeCompare(String(b.tier)) || (Number(a.to) || 0) - (Number(b.to) || 0))
      // (wave F [31]) A fissure's enemy levels: its node's own (DE's ExportRegions minEnemyLevel / maxEnemyLevel), 100 more
      // on the Steel Path, as for incursions. The world state gives a fissure no level, and the wiki's Void Fissure page
      // gives none by tier [S]: each tier is placed on nodes of matching level, and the node's level is assumed to hold.
      .map(f => { const lv0 = o.nodeLevel ? o.nodeLevel(f.node) : null, lv = lv0 ? (f.hard ? [lv0[0] + 100, lv0[1] + 100] : lv0) : null;
        return row([missionType(f.type) || 'Mission', faction(f.node)].filter(Boolean).join(' - ') + (lv ? ' (' + lv[0] + '-' + lv[1] + ')' : ''), [(TIERS[f.tier] || f.tier) + ' fissure', node(f.node)].filter(Boolean).join(' · '), { to: Number(f.to) || 0, hard: !!f.hard, tier: f.tier, levels: lv }); });
    if (!out.fissures.length) {   // a helper from before the list: the counts per tier only
      out.fissures = Object.keys(w.fissures || {}).sort().filter(k => Number(w.fissures[k]) > 0).map(k => {
        const hard = /Hard$/.test(k), t = k.replace(/Hard$/, ''), n = Number(w.fissures[k]);
        return row((TIERS[t] || t) + ' fissures', n + ' open', { hard, n, tier: t });
      });
    }

    // The Sortie's and the Archon Hunt's three missions, ticked as far as the account shows them done.
    // How many are done: the larger of what the account shows and what the mission history shows (the history knows
    // of a mission as soon as it ends; the account only after it is read again).
    const doneOf = (s, task, re) => {
      const acc = missionsDone(task);
      if (!history) return acc;
      const list = (s.missions || []).slice(0, 3);
      let seen = 0;
      while (seen < list.length && wonAt(list[seen].node, s.from, s.to, modeIs(re))) seen++;
      return Math.max(seen, acc == null ? 0 : acc);
    };
    const state = (n, task) => n == null ? '' : n >= 3 ? 'done' : (task && !task.done && missionsDone(task) === n ? task.detail : n + ' of 3 missions');
    const three = (s, levels, n, label) => {
      return (s.missions || []).slice(0, 3).map((m, i) => row(
        (label ? label + ': ' : '') + (missionType(m.type) || 'Mission') + (levels[i] ? ' (' + levels[i] + ')' : ''),
        [node(m.node), m.modifier ? 'Conditions: ' + conditionName(m.modifier) : ''].filter(Boolean).join(' · '), { done: n == null ? null : i < n, counted: false }));
    };
    // The reward pool under the missions: one of these is paid for finishing all three. The one the account got from
    // this very Sortie or hunt (o.received: { sortie, archon }, the store id of the item) is ticked.
    const poolRows = (pool, got, extra) => pool.map(p => row(p.name, [p.rarity || '', p.chance != null ? (Math.round(p.chance * 100) / 100) + '%' : '', p.parts || ''].filter(Boolean).join(' · '),
      { group: 'Reward pool: one of these for all three missions', counted: false, done: got && poolKey(got) === poolKey(p.name) ? true : null })).concat(extra || []);
    const received = o.received || {};
    out.sortie = [];
    if (w.sortie && running(w.sortie.from, w.sortie.to, now)) {
      const n = doneOf(w.sortie, tasks.sortie, /sortie/i);
      out.sortie = three(w.sortie, SORTIE_LEVELS, n, '');
      if (!out.sortie.length) out.sortie.push(row('Sortie', '', { done: n == null ? null : n >= 3, counted: false }));
      out.sortie = out.sortie.concat(poolRows(sortiePool(o.sortieRewards), received.sortie));
      notes.sortie = bossOf(w.sortie.boss) + (state(n, tasks.sortie) ? ' · ' + state(n, tasks.sortie) : '');
      ends.sortie = Number(w.sortie.to) || 0;
      ends.sortieDone = n != null && n >= 3;
    }
    out.archon = [];
    if (w.archon && running(w.archon.from, w.archon.to, now)) {
      const n = doneOf(w.archon, tasks.archon, /archon/i);
      out.archon = three(w.archon, ARCHON_LEVELS, n, 'Archon Hunt');
      if (!out.archon.length) out.archon.push(row('Archon Hunt', '', { done: n == null ? null : n >= 3, counted: false }));
      const shard = SHARD[w.archon.boss];
      out.archon = out.archon.concat(poolRows(ARCHON_POOL, received.archon,
        [row((shard ? shard + ' Archon Shard' : 'The Archon\'s shard'), 'always, on top of the pool item', { group: 'Guaranteed reward', counted: false, done: n != null && n >= 3 ? true : null })]));
      notes.archon = (BOSS[w.archon.boss] || bossOf(w.archon.boss)) + (SHARD[w.archon.boss] ? ' · ' + SHARD[w.archon.boss] + ' Archon Shard' : '') + (state(n, tasks.archon) ? ' · ' + state(n, tasks.archon) : '');
      ends.archon = Number(w.archon.to) || 0;
      ends.archonDone = n != null && n >= 3;
    }

    return TABS.map(t => {
      const rows = out[t.id] || [];
      let count = rows.filter(r => r.counted).reduce((s, r) => s + (r.n || 1), 0);
      if (t.id === 'sortie' || t.id === 'archon') count = rows.length && !ends[t.id + 'Done'] ? 1 : 0;   // one Sortie, one hunt, until it is done
      if (t.id === 'incursions') count = ends.incursionsLeft || 0;                      // how many are still to do today
      // `allDone`: nothing left to count because you did it all (the page shows a tick in place of 0).
      const allDone = count === 0 && (t.id === 'sortie' || t.id === 'archon' ? !!ends[t.id + 'Done'] : rows.some(r => r.done === true));
      return { id: t.id, name: t.name, count, allDone, note: notes[t.id] || '', to: ends[t.id] || 0, rows };
    }).filter(t => t.rows.length > 0);
  }

  // When a tab's contents will next change by themselves (something ends or begins); 0 when nothing is timed.
  function nextChange(list, now) {
    let at = Infinity;
    for (const t of list || []) {
      if (t.to > now) at = Math.min(at, t.to);
      for (const r of t.rows) { if (r.to > now) at = Math.min(at, r.to); if (r.from > now) at = Math.min(at, r.from); }
    }
    return Number.isFinite(at) ? at : 0;
  }

  // (s57, ready for the Tau update) Names for faction and mission-type numbers the game data uses but Pantheon's
  // lists do not know (ExportRegions has only the numbers). The live world state names them for the same nodes:
  // fissures, alerts and sortie or archon missions give a node's mission type ("MT_EXTERMINATION"), and an invasion is
  // fought on a node of its defending faction ("FC_CORPUS"). regionOf(node) gives the node's ExportRegions row;
  // known: { factions, missions } as the page keeps them (number -> name). Returns { factions, missions } with only
  // the numbers not known before, each with a name made from the game's own code.
  function learnNames(world, regionOf, known) {
    const k = known || {}, out = { factions: {}, missions: {} }, w = world || {};
    if (typeof regionOf !== 'function') return out;
    const knownOf = (map, n) => map && Object.prototype.hasOwnProperty.call(map, String(n));
    const mission = (node, type) => {
      const r = node ? regionOf(node) : null, n = r ? r.missionIndex : null, name = missionType(type);
      if (n == null || !name || knownOf(k.missions, n) || knownOf(out.missions, n)) return;
      out.missions[String(n)] = name;
    };
    for (const f of w.fissureList || []) if (f) mission(f.node, f.type);
    for (const a of w.alerts || []) if (a) mission(a.node, a.type);
    for (const m of (w.sortie && w.sortie.missions) || []) if (m) mission(m.node, m.type);
    for (const m of (w.archon && w.archon.missions) || []) if (m) mission(m.node, m.type);
    for (const inv of w.invasions || []) {
      if (!inv || !inv.node || !inv.defender) continue;
      const r = regionOf(inv.node), n = r ? r.factionIndex : null, name = factionName(inv.defender);
      if (n == null || !name || knownOf(k.factions, n) || knownOf(out.factions, n)) continue;
      out.factions[String(n)] = name;
    }
    return out;
  }

  // ExportRegions' missionIndex (checked against a node of each: Tolstoj 0, M Prime 1, Apollodorus 2, Caloris 3,
  // Terminus 4, Elion 5, Suisei 7, Lares 8, Boethius 9, Odin 13, Ludi 14, Naeglar 15, Kiliken 17, Oestrus 21, Pandora 24,
  // Kepler 25, Koro 26, Caracol 27, Olympus 33, Everview Arc 34, Tuvul Commons 35, Oro Works 36, Cambire 38). The page
  // (WORLD_TAB_MISSIONS) and the helper's alerts (alert-picks.js) name a node's mission by it.
  const MISSIONS = { 0: 'Assassination', 1: 'Exterminate', 2: 'Survival', 3: 'Rescue', 4: 'Sabotage', 5: 'Capture', 7: 'Spy', 8: 'Defense', 9: 'Mobile Defense',
    13: 'Interception', 14: 'Hijack', 15: 'Hive', 17: 'Excavation', 21: 'Infested Salvage', 24: 'Pursuit', 25: 'Rush', 26: 'Assault', 27: 'Defection', 33: 'Disruption',
    34: 'Void Flood', 35: 'Void Cascade', 36: 'Void Armageddon', 38: 'Alchemy' };

  const api = { arbitrationTier, ARBITRATION_TIERS, MISSIONS, TABS, TIERS, SORTIE_LEVELS, ARCHON_LEVELS, tabs, nextChange, plain, missionsDone, learnNames };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  (typeof window !== 'undefined' ? window : globalThis).PantheonWorldTabs = api;   // globalThis: the helper's JavaScript engine
})();
