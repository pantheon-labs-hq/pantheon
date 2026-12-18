// Tests for the header's world state tabs (app/js/engine/world-tabs.js), over a made-up world view, a made-up
// "what the account shows done" and made-up quests.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('world tabs: ' + name, fn);
  const W = window.PantheonWorldTabs;
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const NOW = 1800000000000;
  const world = {
    goals: [{ tag: 'TestOperation', desc: 'GhoulPurge', node: 'SolNode228', from: NOW - DAY, to: NOW + 19 * DAY, healthPct: 0.68, rewards: [{ item: '/Lotus/Weapons/Test/Opticor', count: 1 }] },
      { tag: 'OldOne', from: NOW - 9 * DAY, to: NOW - DAY }, { tag: 'NotYet', from: NOW + DAY, to: NOW + 2 * DAY }],
    alerts: [{ node: 'SolNode2', type: 'MT_TERRITORY', from: NOW - HOUR, to: NOW + 2 * HOUR, rewards: [{ item: '/Lotus/Types/Items/MiscItems/UtilityUnlocker', count: 3 }] },
      { node: 'SolNode3', type: 'MT_RESCUE', to: NOW - HOUR, rewards: [] }],
    trader: { node: 'EarthHUB', from: NOW + 2 * DAY, to: NOW + 4 * DAY, items: ['/Lotus/A'] },
    invasions: [{ node: 'SolNode1', attacker: 'FC_CORPUS', defender: 'FC_GRINEER', count: 6720, goal: 10000, attackerRewards: [{ item: '/Lotus/Types/Items/Research/EnergyComponent', count: 3 }], defenderRewards: [{ item: '/Lotus/Types/Items/Research/ChemComponent', count: 1 }] },
      { node: 'SolNode9', attacker: 'FC_INFESTATION', defender: 'FC_CORPUS', count: -5570, goal: 10000, attackerRewards: [], defenderRewards: [{ item: '/Lotus/Types/Items/Research/BioComponent', count: 2 }] }],
    projects: [45, 80],
    syndicates: [{ tag: 'SteelMeridianSyndicate', from: NOW - HOUR, to: NOW + 8 * HOUR, nodes: ['SolNode5', 'SolNode6'] }, { tag: 'RedVeilSyndicate', from: NOW - HOUR, to: NOW + 8 * HOUR, nodes: ['SolNode7'] },
      { tag: 'PerrinSyndicate', from: NOW - 3 * DAY, to: NOW - DAY, nodes: ['SolNode8'] }],
    fissureList: [{ tier: 'VoidT3', hard: false, node: 'SolNode5', type: 'MT_DEFENSE', from: NOW - HOUR, to: NOW + 37 * MIN },
      { tier: 'VoidT1', hard: true, node: 'SolNode1', type: 'MT_MOBILE_DEFENSE', from: NOW - HOUR, to: NOW + 31 * MIN },
      { tier: 'VoidT1', hard: false, node: 'SolNode2', type: 'MT_EXCAVATE', from: NOW - HOUR, to: NOW + 18 * MIN },
      { tier: 'VoidT6', hard: false, node: 'SolNode6', type: 'MT_SURVIVAL', from: NOW - 3 * HOUR, to: NOW - MIN }],
    fissures: { VoidT1: 1, VoidT1Hard: 1, VoidT3: 1 },
    sortie: { boss: 'SORTIE_BOSS_RUK', from: NOW - HOUR, to: NOW + 8 * HOUR, missions: [{ type: 'MT_RESCUE', node: 'SolNode5', modifier: 'SORTIE_MODIFIER_SECONDARY_ONLY' }, { type: 'MT_SABOTAGE', node: 'SolNode6', modifier: 'SORTIE_MODIFIER_ELEMENTAL_BUFF' }, { type: 'MT_DEFENSE', node: 'SolNode7', modifier: '' }] },
    archon: { boss: 'SORTIE_BOSS_BOREAL', from: NOW - DAY, to: NOW + 2 * DAY, missions: [{ type: 'MT_INTEL', node: 'SolNode5' }, { type: 'MT_DEFENSE', node: 'SolNode6' }, { type: 'MT_ASSASSINATION', node: 'SolNode7' }] }
  };
  const names = { SolNode1: 'Galatea (Neptune)', SolNode2: 'Hydra (Pluto)', SolNode5: 'Rhea (Saturn)', SolNode6: 'Olympus (Mars)' };
  const factions = { SolNode1: 'Grineer', SolNode2: 'Corpus', SolNode5: 'Grineer' };
  const opts = {
    nodeName: c => names[c] || '', nodeFaction: c => factions[c] || '',
    itemName: id => ({ '/Lotus/Types/Items/MiscItems/UtilityUnlocker': 'Exilus Adapter' })[id] || '',
    game: { tasks: { sortie: { done: false, detail: '1 of 3 missions' }, archon: { done: true, detail: 'done' }, incursions: { done: false, detail: '2 of 6 done today' } } },
    quests: [{ name: 'The Waverider', state: 'not started' }, { name: 'The New War', state: 'done' }, { name: 'Jade Shadows', state: 'started' }],
    syndicateName: tag => ({ SteelMeridianSyndicate: 'Steel Meridian' })[tag] || '', stance: tag => tag === 'RedVeilSyndicate' ? 'hostile' : 'friendly'
  };
  const by = (list, id) => list.find(t => t.id === id);

  T('the nine tabs come in the game\'s order with their counts; an empty world or account gives none', () => {
    const t = W.tabs(world, NOW, opts);
    return t.map(x => x.id + ':' + x.count).join(',') === 'events:1,quests:2,alerts:1,incursions:4,invasions:2,syndicates:2,fissures:3,sortie:1,archon:0' &&
      W.TABS.map(x => x.id).join() === 'events,quests,alerts,incursions,invasions,syndicates,fissures,sortie,archon' &&
      W.tabs(null, NOW).length === 0 && W.tabs({}, NOW, {}).length === 0 && W.tabs({ fissures: { VoidT1: 0 }, alerts: [], goals: [] }, NOW).length === 0;
  });

  T('events with how far they are, unfinished quests (started first), alerts with Baro on his way and not counted until he is here', () => {
    const t = W.tabs(world, NOW, opts), ev = by(t, 'events').rows[0], q = by(t, 'quests').rows, al = by(t, 'alerts').rows;
    const here = by(W.tabs(world, NOW + 3 * DAY, opts), 'alerts');
    return ev.text === 'Ghoul Purge' && ev.detail === 'Sol Node228 · 68% left · Opticor' && ev.bar === 0.68 && ev.to === NOW + 19 * DAY &&
      q.map(r => r.text + '=' + r.detail).join(';') === 'Jade Shadows=started;The Waverider=not started' &&
      al.length === 2 && al[1].text === 'Interception - Corpus' && al[1].detail === 'Hydra (Pluto) · 3 Exilus Adapter' && al[1].to === NOW + 2 * HOUR && al[1].done === null &&
      al[0].text === 'Baro Ki\'Teer' && al[0].detail === 'on his way to Earth HUB' && al[0].from === NOW + 2 * DAY && al[0].counted === false &&
      here.count === 1 && here.rows.length === 1 && here.rows[0].detail === 'Earth HUB · 1 things for sale' && here.rows[0].to === NOW + 4 * DAY &&
      !by(W.tabs(world, NOW, Object.assign({}, opts, { quests: null })), 'quests');
  });

  T('incursions say how many of today\'s are left; invasions show both sides\' share, the rewards and the construction', () => {
    const t = W.tabs(world, NOW, opts), inc = by(t, 'incursions'), inv = by(t, 'invasions').rows;
    return inc.count === 4 && inc.rows[0].detail === '2 of 6 done today' && Math.abs(inc.rows[0].bar - 1 / 3) < 1e-9 && /not known right now/.test(inc.note) &&
      !by(W.tabs(world, NOW, { game: { tasks: {} } }), 'incursions') &&
      inv[0].text === 'Galatea (Neptune)' && inv[0].detail === 'Corpus 83.6% — 16.4% Grineer · 3 Energy Component or Chem Component' && Math.abs(inv[0].bar - 0.836) < 1e-9 &&
      inv[1].detail === 'Infested 44.3% — 55.7% Corpus · 2 Bio Component' && Math.abs(inv[1].bar - 0.443) < 1e-9 &&
      inv[0].sides.attacker.name === 'Corpus' && inv[0].sides.defender.name === 'Grineer' && Math.abs(inv[0].sides.attacker.share - 0.836) < 1e-9 && Math.abs(inv[0].sides.defender.share - 0.164) < 1e-9 &&
      inv[0].sides.attacker.rewards === '3 Energy Component' && inv[0].sides.defender.rewards === 'Chem Component' && inv[1].sides.attacker.name === 'Infested' && inv[1].sides.attacker.rewards === '' && inv[0].done === null && inv[0].counted === true &&
      inv[2].text === 'Construction: Fomorian' && inv[2].detail === '45% built' && inv[2].counted === false && inv[3].text === 'Construction: Razorback Armada' && inv[3].bar === 0.8;
  });

  T('syndicate missions under their names, the hostile syndicates last and not counted; fissures one by one, Lith first, Steel Path marked, the closed one gone', () => {
    const t = W.tabs(world, NOW, opts), sy = by(t, 'syndicates').rows, fi = by(t, 'fissures').rows;
    const all = by(W.tabs(world, NOW, Object.assign({}, opts, { stance: null })), 'syndicates');
    const turned = by(W.tabs(world, NOW, Object.assign({}, opts, { stance: tag => tag === 'RedVeilSyndicate' ? 'friendly' : tag === 'SteelMeridianSyndicate' ? 'hostile' : 'neutral' })), 'syndicates');
    const old = by(W.tabs({ fissures: { VoidT1: 3, VoidT4Hard: 2 } }, NOW), 'fissures');
    return sy.map(r => r.group + ':' + r.text + ':' + r.detail).join(';') === 'Steel Meridian:Rhea (Saturn):Grineer;Steel Meridian:Olympus (Mars):;Red Veil:Sol Node7:' && sy[0].to === NOW + 8 * HOUR &&
      sy.map(r => r.stance + (r.counted ? '+' : '-')).join() === 'friendly+,friendly+,hostile-' && by(t, 'syndicates').count === 2 &&
      all.count === 3 && all.rows[2].group === 'Red Veil' && all.rows[2].text === 'Sol Node7' && all.rows[2].stance === '' &&
      turned.rows.map(r => r.group).join() === 'Red Veil,Steel Meridian,Steel Meridian' && turned.count === 1 &&
      fi.map(r => r.text + '|' + r.detail + '|' + r.hard).join(';') === 'Excavation - Corpus|Lith fissure · Hydra (Pluto)|false;Mobile Defense - Grineer|Lith fissure · Galatea (Neptune)|true;Defense - Grineer|Neo fissure · Rhea (Saturn)|false' &&
      fi[0].to === NOW + 18 * MIN && old.count === 5 && old.rows[0].text === 'Lith fissures' && old.rows[1].hard === true;
  });

  T('the Sortie and the Archon Hunt list their three missions with levels and conditions, ticked as far as the account shows', () => {
    const t = W.tabs(world, NOW, opts), so = by(t, 'sortie'), ar = by(t, 'archon'), blind = by(W.tabs(world, NOW, {}), 'sortie');
    const missions = t0 => t0.rows.filter(r => !r.group);
    return so.note === 'General Sargas Ruk · 1 of 3 missions' && so.to === NOW + 8 * HOUR && missions(so).map(r => r.text + '|' + r.detail + '|' + r.done).join(';') ===
        'Rescue (50-60)|Rhea (Saturn) · Conditions: Weapon Restriction: Pistol Only|true;Sabotage (65-80)|Olympus (Mars) · Conditions: Elemental Buff|false;Defense (80-100)|Sol Node7|false' &&
      ar.note === 'Archon Boreal · Azure Archon Shard · done' && missions(ar).length === 3 && missions(ar).every(r => r.done === true) && ar.rows[2].text === 'Archon Hunt: Assassination (145-150)' && ar.rows[0].text === 'Archon Hunt: Spy (130-135)' &&
      blind.note === 'General Sargas Ruk' && blind.rows.every(r => r.done === null) && so.count === 1 && !so.allDone && ar.count === 0 && ar.allDone === true && W.missionsDone({ done: true }) === 3 && W.missionsDone({ detail: '2 of 3 missions' }) === 2 && W.missionsDone(null) === null;
  });

  T('the reward pools sit under the missions: the Sortie\'s with the drop table\'s chances, the hunt\'s as the game lists it, what the account got ticked', () => {
    const drops = [{ itemName: 'Ayatan Anasa Sculpture', chance: 28 }, { itemName: '4000 Endo', chance: 12 }, { itemName: 'Forma', chance: 2.5 }, { itemName: 'Exilus Warframe Adapter', chance: 2.5 },
      { itemName: 'Legendary Core', chance: 0.19 }, { itemName: '6000X Kuva', chance: 12 }, { itemName: 'Affinity Booster', chance: 3.27 }, { itemName: 'Mod Drop Chance Booster', chance: 3.27 },
      { itemName: 'Rifle Riven Mod', chance: 7 }, { itemName: 'Melee Riven Mod', chance: 9.8 }, { itemName: 'Kitgun Riven Mod', chance: 1 }];
    const more = Object.assign({}, opts, { sortieRewards: drops, received: { sortie: '/Lotus/StoreItems/Upgrades/Mods/Randomized/RawModularPistolRandomMod', archon: '/Lotus/StoreItems/Types/Items/MiscItems/AyatanSculptureAnasa' } });
    const pool = t0 => t0.rows.filter(r => /^Reward pool/.test(r.group));
    const so = pool(by(W.tabs(world, NOW, more), 'sortie')), ar = by(W.tabs(world, NOW, more), 'archon'), plain = pool(by(W.tabs(world, NOW, opts), 'sortie'));
    const riven = so.find(r => r.text === 'Riven Mod'), boost = so.find(r => r.text === '3 Day Booster'), last = ar.rows[ar.rows.length - 1];
    return so.length === 10 && so[0].text === 'Ayatan Anasa Sculpture' && so[0].detail === 'Common · 28%' && so[0].done === null &&
      riven.detail === 'Common · 17.8% · Melee 9.8%, Rifle 7%, Kitgun 1%' && riven.done === true && boost.detail === 'Uncommon · 6.54% · Affinity 3.27%, Mod Drop Chance 3.27%' &&
      so.find(r => r.text === 'Kuva x 6,000').detail === 'Uncommon · 12%' && so.find(r => r.text === 'Orokin Reactor Blueprint').detail === 'Rare' && so.filter(r => r.done === true).length === 1 && so.every(r => r.counted === false) &&
      plain.length === 10 && plain[0].detail === 'Common' && plain.every(r => r.done === null) &&
      pool(ar).length === 10 && pool(ar).find(r => r.text === 'Ayatan Anasa Sculpture').done === true && pool(ar).find(r => r.text === '8,000 Endo').detail === 'Uncommon' && pool(ar).filter(r => r.done === true).length === 1 &&
      last.group === 'Guaranteed reward' && last.text === 'Azure Archon Shard' && last.done === true;
  });

  T('live extras (opt-in): each side of an invasion gets its two missions, matched by the reward it pays; the Zariman, Cavia and Hex bounties join the Syndicate tab under their own headings; off, or past their end, nothing is added', () => {
    const ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    const w2 = Object.assign({}, world, { invasions: [{ id: ID.toUpperCase(), node: 'SolNode1', attacker: 'FC_CORPUS', defender: 'FC_GRINEER', count: 6720, goal: 10000,
      attackerRewards: [{ item: '/Lotus/StoreItems/Types/Items/Research/EnergyComponent', count: 3 }], defenderRewards: [{ item: '/Lotus/Types/Items/Research/ChemComponent', count: 3 }] }] });
    const extras = { setting: 'on', invasions: [
      { id: ID, node: 'SolNode1', ally: 'FC_GRINEER', missions: ['Exterminate', 'Defense'], pay: [{ item: '/Lotus/Types/Items/Research/ChemComponent', count: 3 }] },
      { id: ID, node: 'SolNode1', ally: 'FC_CORPUS', missions: ['Capture', 'Territory'], pay: [{ item: '/Lotus/Types/Items/Research/EnergyComponent', count: 3 }] },
      { id: 'bbbbbbbbbbbbbbbbbbbbbbbb', node: 'SolNode9', ally: 'FC_CORPUS', missions: ['Spy', 'Rescue'], pay: [] }],
      bounties: { to: NOW + HOUR, rot: 'B', vaultRot: 'C', zarimanFaction: 'FC_GRINEER', bounties: {
        ZarimanSyndicate: [{ node: 'SolNode5', challenge: '/Lotus/Types/Challenges/Zariman/ZarimanFindMelicaCacheChallenge', ally: '' }], EntratiLabSyndicate: [],
        HexSyndicate: [{ node: 'SolNode6', challenge: '/Lotus/Types/Challenges/Vania/VaniaAbilityKillEasy', ally: '/Lotus/Types/Gameplay/1999Wf/ProtoframeAllies/AoiAllyAgent' }] } } };
    const on = W.tabs(w2, NOW, Object.assign({}, opts, { extras })), inv = by(on, 'invasions'), syn = by(on, 'syndicates');
    const off = W.tabs(w2, NOW, Object.assign({}, opts, { extras: Object.assign({}, extras, { setting: 'off' }) }));
    const late = W.tabs(w2, NOW, Object.assign({}, opts, { extras: Object.assign({}, extras, { bounties: Object.assign({}, extras.bounties, { to: NOW - MIN }) }) }));
    const zar = syn.rows.find(r => /^Zariman bounties/.test(r.group || '')), hex = syn.rows.find(r => /bounties \(the Hex\)$/.test(r.group || ''));
    return /Missions: Capture, Interception for 3 .+; Exterminate, Defense for 3 /.test(inv.rows[0].detail) && /browse\.wf/.test(inv.note) &&
      !!zar && /Grineer on board$/.test(zar.group) && zar.text === 'Rhea (Saturn)' && zar.detail === 'Challenge: Find Melica Cache' && zar.to === NOW + HOUR &&
      !!hex && hex.text === 'Olympus (Mars)' && hex.detail === 'Challenge: Ability Kill \u00b7 with Aoi' && /browse\.wf/.test(syn.note) &&
      !/Missions:/.test(by(off, 'invasions').rows[0].detail) && !by(off, 'syndicates').rows.some(r => /bounties/.test(r.group || '')) && !by(off, 'invasions').note &&
      /Missions:/.test(by(late, 'invasions').rows[0].detail) && !by(late, 'syndicates').rows.some(r => /bounties/.test(r.group || ''));
  });
  T('with the schedule: this hour\'s arbitration and the next in Alerts, today\'s six incursions with mission, faction and level', () => {
    const HOUR0 = NOW - 20 * MIN, DAY0 = NOW - 5 * HOUR;
    const schedule = { arbitrations: [{ from: HOUR0, to: HOUR0 + HOUR, node: 'SolNode5' }, { from: HOUR0 + HOUR, to: HOUR0 + 2 * HOUR, node: 'SolNode9' }, { from: HOUR0 + 2 * HOUR, to: HOUR0 + 3 * HOUR, node: 'SolNode1' }],
      incursions: { from: DAY0, to: DAY0 + DAY, nodes: ['SolNode2', 'SolNode5', 'SolNode6', 'SolNode7', 'SolNode1', 'SolNode9'] } };
    const more = { schedule, nodeMission: c => ({ SolNode2: 'Spy', SolNode5: 'Survival', SolNode9: 'Defense' })[c] || '', nodeLevel: c => ({ SolNode2: [6, 8], SolNode5: [21, 26] })[c] || null };
    const withAcc = W.tabs(world, NOW, Object.assign({}, opts, more)), noAcc = W.tabs(world, NOW, Object.assign({}, more, { nodeName: opts.nodeName, nodeFaction: opts.nodeFaction }));
    const al = by(withAcc, 'alerts'), inc = by(withAcc, 'incursions'), inc2 = by(noAcc, 'incursions');
    const later = by(W.tabs(world, NOW + 50 * MIN, Object.assign({}, opts, more)), 'alerts').rows.filter(r => /rbitration/.test(r.text));
    return al.count === 2 && al.rows.length === 4 && al.rows.map(r => r.arb || (/^Baro/.test(r.text) ? 'baro' : 'alert')).join() === 'now,next,baro,alert' && al.rows[0].text === 'Arbitration: Survival - Grineer' && al.rows[0].detail === 'Rhea (Saturn) · tier F (S best, F worst) · schedule from browse.wf' && W.arbitrationTier('SolNode23') === 'S' && W.arbitrationTier('ClanNode22') === 'A' && W.arbitrationTier('SolNode64') === 'D' && W.arbitrationTier('SolNode5') === 'F' &&
      Object.values(W.ARBITRATION_TIERS).join(' ').split(' ').length === 41 && al.rows[0].to === HOUR0 + HOUR && al.rows[0].counted === true &&
      al.rows[1].text === 'Next arbitration: Defense' && al.rows[1].from === HOUR0 + HOUR && al.rows[1].to === 0 && al.rows[1].counted === false &&
      later.length === 2 && later[0].text === 'Arbitration: Defense' && later[1].text === 'Next arbitration: Grineer' &&
      inc.count === 4 && inc.rows.length === 7 && inc.rows[0].text === 'Today\'s incursions' && inc.rows[1].text === 'Spy - Corpus (106-108)' && inc.rows[1].detail === 'Hydra (Pluto)' && inc.rows[2].text === 'Survival - Grineer (121-126)' &&
      inc.rows[4].text === 'Mission' && inc.rows[4].detail === 'Sol Node7' && inc.to === DAY0 + DAY && /browse\.wf/.test(inc.note) && /not which/.test(inc.note) &&
      inc2.count === 6 && inc2.rows.length === 6 && !/not which/.test(inc2.note) &&
      !by(W.tabs(world, NOW + 2 * DAY, Object.assign({}, more)), 'incursions') && W.nextChange(withAcc, NOW) === NOW + 18 * MIN;
  });

  // (s58, plan 40 phase 4) The bonus gear the game's log wrote, on the arbitration it was written for. Made-up paths.
  T('the arbitration shows the bonus Warframe and weapons from the game log, only on its own node and hour', () => {
    const HOUR0 = NOW - 20 * MIN;
    const schedule = { arbitrations: [{ from: HOUR0, to: HOUR0 + HOUR, node: 'SolNode5' }, { from: HOUR0 + HOUR, to: HOUR0 + 2 * HOUR, node: 'SolNode9' }] };
    const names = { '/Lotus/Powersuits/MadeUp/MadeUp': 'Madeup', '/Lotus/Weapons/MadeUp/Gun': 'Made Gun' };
    const itemName = id => names[id] || '';
    const bonus = { at: HOUR0 + 5 * MIN, node: 'SolNode5', place: 'Saturn - Rhea', suit: '/Lotus/Powersuits/MadeUp/MadeUp', weapons: ['/Lotus/Weapons/MadeUp/Gun', '/Lotus/Weapons/MadeUp/Unnamed'] };
    const run = b => by(W.tabs(world, NOW, Object.assign({}, opts, { schedule, itemName, arbitrationBonus: b })), 'alerts').rows;
    const on = run(bonus), old = run(Object.assign({}, bonus, { at: HOUR0 - 2 * HOUR })), other = run(Object.assign({}, bonus, { node: 'SolNode9' }));
    return /your bonus: Madeup, Made Gun, Unnamed \(from the game log; each player gets their own\)/.test(on[0].detail) && !/bonus/.test(on[1].detail) &&
      !/bonus/.test(old[0].detail) && !/bonus/.test(other[0].detail) && !/bonus/.test(run(null)[0].detail);
  });
  T('incursions are ticked from the mission history: a Steel Path success on the node inside the day, held against the account\'s count', () => {
    const DAY0 = NOW - 5 * HOUR;
    const schedule = { arbitrations: [], incursions: { from: DAY0, to: DAY0 + DAY, nodes: ['SolNode2', 'SolNode5', 'SolNode6', 'SolNode7', 'SolNode1', 'SolNode9'] } };
    const run = (node, more) => Object.assign({ node, steelPath: true, outcome: 'succeeded', endedAt: NOW - HOUR }, more || {});
    const noise = [run('SolNode6', { outcome: 'failed' }), run('SolNode7', { steelPath: false }), run('SolNode1', { endedAt: NOW - 6 * HOUR }), run('SolNode99'), run('SolNode1', { endedAt: DAY0 + DAY + MIN }), null];
    const tab = missions => by(W.tabs(world, NOW, Object.assign({}, opts, { schedule, missions })), 'incursions');
    const marks = t0 => t0.rows.slice(1).map(r => r.done === true ? 'y' : r.done === false ? 'n' : '?').join('');
    const agree = tab(noise.concat([run('SolNode2'), run('SolNode5', { endedAt: NOW - 2 * HOUR }), run('SolNode2')]));
    const fewer = tab(noise.concat([run('SolNode2')])), more = tab(noise.concat([run('SolNode2'), run('SolNode5'), run('SolNode9')])), none = tab(null);
    const noCount = by(W.tabs(world, NOW, { schedule, missions: [run('SolNode5')] }), 'incursions');
    return marks(agree) === 'yynnnn' && agree.count === 4 && /agrees with your account/.test(agree.note) && agree.rows[0].detail === '2 of 6 done today' &&
      marks(fewer) === 'y?????' && fewer.count === 4 && /shows 1 of the 2 your account counts/.test(fewer.note) &&
      marks(more) === 'yynnny' && more.count === 3 && /more than your account copy counts \(2\)/.test(more.note) && more.rows[0].detail === '3 of 6 done today (from your mission history)' && more.rows[0].bar === 0.5 &&
      marks(none) === '??????' && none.count === 4 && /would say which/.test(none.note) &&
      noCount.rows.map(r => r.done === true ? 'y' : r.done === false ? 'n' : '?').join('') === '?y????' && noCount.count === 5 && /Ticked from your mission history\.$/.test(noCount.note);
  });

  T('what the mission history shows done is ticked and leaves the count: an alert, Sortie and Archon Hunt missions, a syndicate mission, an invasion whose reward is earned', () => {
    const run = (node, mode, more) => Object.assign({ node, mode, outcome: 'succeeded', endedAt: NOW - 10 * MIN }, more || {});
    const w2 = Object.assign({}, world, { invasions: [Object.assign({ id: 'AAAAAAAAAAAAAAAAAAAAAAAA' }, world.invasions[0]), Object.assign({ id: 'bbbbbbbbbbbbbbbbbbbbbbbb' }, world.invasions[1])] });
    const missions = [run('SolNode2', 'ALERT'), run('SolNode2', 'ALERT', { outcome: 'failed' }), run('SolNode5', 'SORTIE'), run('SolNode6', 'SORTIE'), run('SolNode7', 'SORTIE', { endedAt: NOW - 2 * HOUR }),
      run('SolNode5', 'Archon Hunt'), run('SolNode6', 'Archon Hunt'), run('SolNode7', 'Archon Hunt'), run('SolNode6', 'SYNDICATE'), run('SolNode5', null), null];
    const mine = { aaaaaaaaaaaaaaaaaaaaaaaa: { runs: 3, needed: 3, earned: true, side: 'defender' }, bbbbbbbbbbbbbbbbbbbbbbbb: { runs: 1, needed: 3, earned: false, side: 'defender' } };
    const o2 = Object.assign({}, opts, { missions, invasionMine: id => mine[id] || null, game: { tasks: {} } });
    const t = W.tabs(w2, NOW, o2), al = by(t, 'alerts'), so = by(t, 'sortie'), ar = by(t, 'archon'), sy = by(t, 'syndicates'), inv = by(t, 'invasions');
    const plain = W.tabs(w2, NOW, Object.assign({}, o2, { missions: [], invasionMine: () => null }));
    const three = t0 => t0.rows.filter(r => !r.group).map(r => r.done ? 'y' : 'n').join('');
    return al.count === 0 && al.allDone === true && al.rows[1].done === true && al.rows[1].counted === false &&
      by(plain, 'alerts').count === 1 && by(plain, 'alerts').rows[1].done === false && !by(plain, 'alerts').allDone &&
      three(so) === 'yyn' && so.count === 1 && so.note === 'General Sargas Ruk · 2 of 3 missions' && three(ar) === 'yyy' && ar.count === 0 && ar.allDone === true && /· done$/.test(ar.note) &&
      three(by(plain, 'sortie')) === 'nnn' && by(plain, 'archon').count === 1 &&
      sy.rows.map(r => r.done === true ? 'y' : '-').join('') === '-y-' && sy.count === 1 && by(plain, 'syndicates').count === 2 &&
      inv.count === 1 && inv.rows[0].done === true && inv.rows[0].counted === false && /^You: reward earned for the Grineer/.test(inv.rows[0].you) && inv.rows[1].done === false && inv.rows[1].you === 'You: 1 of 3 wins for the Corpus' &&
      by(plain, 'invasions').count === 2;
  });

  T('the next change is the nearest end or start among the tabs and their rows', () => {
    const t = W.tabs(world, NOW, opts);
    return W.nextChange(t, NOW) === NOW + 18 * MIN && W.nextChange(W.tabs(world, NOW + 40 * MIN, opts), NOW + 40 * MIN) === NOW + 2 * HOUR && W.nextChange([], NOW) === 0;
  });
  T('mission types read as the game shows them: Spy (not "Intel"), Interception, Hijack, Defection, Disruption, Exterminate, Legacyte Harvest; a new code reads as written', () => {
    const K = window.PantheonKairos, n = c => K.missionType(c);
    return n('MT_INTEL') === 'Spy' && n('MT_TERRITORY') === 'Interception' && n('MT_RETRIEVAL') === 'Hijack' && n('MT_EVACUATION') === 'Defection' && n('MT_ARTIFACT') === 'Disruption'
      && n('MT_EXTERMINATION') === 'Exterminate' && n('MT_ENDLESS_CAPTURE') === 'Legacyte Harvest' && n('MT_VOID_CASCADE') === 'Void Cascade' && n('MT_SURVIVAL') === 'Survival'
      && n('MT_MOBILE_DEFENSE') === 'Mobile Defense' && n('MT_HELL_SCRUB') === 'Hell Scrub'
      // s58 (mission review): Arena, and the codes that read as their code before
      && n('MT_ARENA') === 'Arena' && n('MT_ARMAGEDDON') === 'Void Armageddon' && n('MT_COUNTER_INTEL') === 'Deception'
      && n('MT_ENDLESS_EXTERMINATION') === 'Sanctuary Onslaught' && n('MT_VAULTS') === 'Netracells'
      && n('MT_TAU_WAR') === 'The Perita Rebellion' && n('MT_SALVAGE') === 'Ayatan Treasure Hunt';
  });
  T('factions, Sortie bosses and Sortie conditions read as the game names them; FC_MITW is The Murmur (the owner); a new code reads as written', () => {
    const K = window.PantheonKairos;
    return K.factionName('FC_INFESTATION') === 'Infested' && K.factionName('FC_MITW') === 'The Murmur' && K.factionName('FC_GRINEER') === 'Grineer' && K.factionName('FC_TAU_HOST') === 'Tau Host'
      && K.bossName('SORTIE_BOSS_HEK') === 'Councilor Vay Hek' && K.bossName('SORTIE_BOSS_INFALAD') === 'Mutalist Alad V' && K.bossName('SORTIE_BOSS_AMAR') === 'Archon Amar'
      && K.sortieCondition('SORTIE_MODIFIER_FIRE') === 'Enemy Elemental Enhancement: Heat' && K.sortieCondition('SORTIE_MODIFIER_POISON') === 'Enemy Elemental Enhancement: Toxin'
      && K.sortieCondition('SORTIE_MODIFIER_SECONDARY_ONLY') === 'Weapon Restriction: Pistol Only' && K.sortieCondition('SORTIE_MODIFIER_NEW_THING') === 'New Thing';
  });
  // (s57) Ready for the Tau update: a faction or kind of mission the lists do not know is named from the live world.
  T('names for unknown faction and mission numbers are learned from the world: a fissure or alert names its node\'s mission type, an invasion its node\'s faction; known numbers are left alone', () => {
    const regions = { NewNode1: { factionIndex: 10, missionIndex: 40 }, NewNode2: { factionIndex: 10, missionIndex: 41 }, OldNode: { factionIndex: 0, missionIndex: 1 } };
    const world = { fissureList: [{ node: 'NewNode1', type: 'MT_TAU_HUNT' }, { node: 'OldNode', type: 'MT_EXTERMINATION' }], alerts: [{ node: 'NewNode2', type: 'MT_ASCENSION' }],
      invasions: [{ node: 'NewNode1', attacker: 'FC_GRINEER', defender: 'FC_TAU_HOST' }, { node: 'Nowhere', defender: 'FC_CORPUS' }] };
    const got = W.learnNames(world, code => regions[code] || null, { factions: { 0: 'Grineer' }, missions: { 1: 'Exterminate' } });
    return got.missions['40'] === 'Tau Hunt' && got.missions['41'] === 'Ascension' && !('1' in got.missions) && got.factions['10'] === 'Tau Host' && !('0' in got.factions) &&
      Object.keys(W.learnNames(null, () => null, {}).missions).length === 0 && Object.keys(W.learnNames(world, null, {}).factions).length === 0;
  });
})(window.PantheonTest);

(function (T) {
  // (wave F [31]) A fissure's levels are its node's (made-up levels), 100 more on the Steel Path; an alert's own
  // levels come first, else its node's; a Nightmare alert is said so.
  const W = window.PantheonWorldTabs, NOW = Date.UTC(2026, 11, 18, 12), MIN = 60000;
  const lv = { SolNode1: [30, 40], SolNode2: [5, 10] };
  const world = {
    fissureList: [{ tier: 'VoidT1', hard: true, node: 'SolNode1', type: 'MT_DEFENSE', from: NOW - MIN, to: NOW + 30 * MIN },
      { tier: 'VoidT2', hard: false, node: 'SolNode2', type: 'MT_DEFENSE', from: NOW - MIN, to: NOW + 30 * MIN },
      { tier: 'VoidT3', hard: false, node: 'SolNode9', type: 'MT_DEFENSE', from: NOW - MIN, to: NOW + 30 * MIN }],
    alerts: [{ node: 'SolNode1', type: 'MT_DEFENSE', from: NOW - MIN, to: NOW + 30 * MIN, rewards: [], levels: [12, 17], nightmare: true },
      { node: 'SolNode2', type: 'MT_DEFENSE', from: NOW - MIN, to: NOW + 30 * MIN, rewards: [] }]
  };
  T('fissures and alerts carry enemy levels: the node\'s, +100 on the Steel Path; an alert\'s own first; Nightmare named', () => {
    const t = W.tabs(world, NOW, { nodeLevel: c => lv[c] || null }), fi = t.find(x => x.id === 'fissures').rows, al = t.find(x => x.id === 'alerts').rows;
    const none = W.tabs(world, NOW, {}).find(x => x.id === 'fissures').rows;
    return fi[0].levels.join() === '130,140' && / \(130-140\)$/.test(fi[0].text) && fi[1].levels.join() === '5,10' && fi[2].levels === null && !/\(/.test(fi[2].text)
      && al[0].text.indexOf('Nightmare: ') === 0 && / \(12-17\)$/.test(al[0].text) && al[0].nightmare && al[1].levels.join() === '5,10' && !al[1].nightmare
      && none.every(r => r.levels === null);
  });
})(window.PantheonTest);
