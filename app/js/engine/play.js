// Pantheon engine: play analytics over the mission ledger (pure functions, no file or network access).
// Input: ledger records from /api/missions (helper/Pantheon.EeLog.psm1, ConvertTo-PantheonMissionRecord).
// Plan: docs/planning/18-play-analytics.md (P1). Usage counts own-kill XP, not shared XP (§2.2): a weapon
// carried but never fired still gets the even-split pool, so only weaponKills says it was used.
'use strict';

(function (global) {
  const isSolo = m => (m.squadMax || 1) <= 1;

  // filter(missions, { sinceMs, steelPath: true|false|null, squad: 'solo'|'squad'|null, type, outcome })
  function filter(missions, f) {
    f = f || {};
    return (missions || []).filter(m =>
      (!f.sinceMs || (m.startedAt || 0) >= f.sinceMs) &&
      (f.steelPath == null || !!m.steelPath === !!f.steelPath) &&
      (!f.squad || (f.squad === 'solo') === isSolo(m)) &&
      (!f.type || m.missionType === f.type) &&
      (!f.outcome || m.outcome === f.outcome));
  }

  function newest(missions) {
    let best = null;
    for (const m of missions || []) if (!best || (m.startedAt || 0) > (best.startedAt || 0)) best = m;
    return best;
  }

  const avg = (sum, n) => n ? Math.round(sum / n) : null;

  // Per mission type: how often, time spent, Steel Path split, solo split, success rate. Sorted most played.
  function byType(missions) {
    const map = new Map();
    for (const m of missions || []) {
      const k = m.missionType || 'unknown';
      if (!map.has(k)) map.set(k, { type: k, count: 0, steelPath: 0, normal: 0, solo: 0, squad: 0, succeeded: 0, timeMs: 0, timed: 0 });
      const r = map.get(k);
      r.count++; if (m.steelPath) r.steelPath++; else r.normal++;
      if (isSolo(m)) r.solo++; else r.squad++;
      if (m.outcome === 'succeeded') r.succeeded++;
      if (m.durationMs > 0) { r.timeMs += m.durationMs; r.timed++; }
    }
    return [...map.values()].map(r => Object.assign(r, { avgMs: avg(r.timeMs, r.timed) }))
      .sort((a, b) => b.count - a.count || b.timeMs - a.timeMs || a.type.localeCompare(b.type));
  }

  // Preferred type: most played; ties go to more time spent. Split by Steel Path on request.
  function preferredType(missions) {
    const t = byType(missions);
    return t.length ? t[0].type : null;
  }

  function soloSquad(missions) {
    const out = { solo: { count: 0, timeMs: 0, timed: 0, succeeded: 0 }, squad: { count: 0, timeMs: 0, timed: 0, succeeded: 0 } };
    for (const m of missions || []) {
      const r = isSolo(m) ? out.solo : out.squad;
      r.count++; if (m.outcome === 'succeeded') r.succeeded++;
      if (m.durationMs > 0) { r.timeMs += m.durationMs; r.timed++; }
    }
    out.solo.avgMs = avg(out.solo.timeMs, out.solo.timed);
    out.squad.avgMs = avg(out.squad.timeMs, out.squad.timed);
    return out;
  }

  // Per item: missions carried, own-kill XP (weapons), ability XP (Warframes), and XP gained in all.
  // Exalted weapons (SPECIAL_*) mirror the Warframe and are left out, as are slots the usage model skips.
  function usage(missions) {
    const map = new Map();
    const get = (id, slot) => {
      if (!map.has(id)) map.set(id, { itemId: id, slot, missions: 0, ownXp: 0, totalXp: 0 });
      return map.get(id);
    };
    for (const m of missions || []) {
      const u = m.usage || {};
      const kills = u.weaponKills || {};
      for (const e of m.used || []) {
        if (!e || !e.itemId || /^SPECIAL_/.test(e.slot)) continue;
        const r = get(e.itemId, e.slot);
        r.missions++; r.totalXp += e.xp || 0;
        if (e.slot === 'SUIT_SLOT') r.ownXp += Math.max(0, u.abilityOnly || 0);
        else if (kills[e.itemId] != null) r.ownXp += Math.max(0, kills[e.itemId]);
      }
    }
    return [...map.values()].sort((a, b) => b.ownXp - a.ownXp || b.missions - a.missions);
  }

  // The loadout a mission was played with: the Warframe and weapons that gained XP, in slot order.
  const SLOT_ORDER = ['SUIT_SLOT', 'LONG_GUN_SLOT', 'PISTOL_SLOT', 'MELEE_SLOT', 'HEAVY_GUN_SLOT'];
  function loadoutOf(m) {
    const parts = (m.used || []).filter(e => e && e.itemId && SLOT_ORDER.includes(e.slot))
      .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
    return parts.length ? { key: parts.map(e => e.itemId).join('|'), parts: parts.map(e => ({ slot: e.slot, itemId: e.itemId })) } : null;
  }

  // Loadouts per mission type: each type's loadouts, most used first. presets (optional): the account's saved
  // presets (PantheonAccount.buildAccount().presets), to name loadouts whose preset was not recorded (R145).
  function loadoutsByType(missions, presets) {
    const types = new Map();
    for (const m of missions || []) {
      const lo = loadoutOf(m);
      if (!lo) continue;
      const t = m.missionType || 'unknown';
      if (!types.has(t)) types.set(t, new Map());
      const los = types.get(t);
      if (!los.has(lo.key)) los.set(lo.key, Object.assign({ count: 0, steelPath: 0 }, lo));
      const r = los.get(lo.key); r.count++; if (m.steelPath) r.steelPath++;
      const p = presetMatch(m, presets);
      if (p && (!r.match || (r.match.how !== 'recorded' && p.how === 'recorded'))) { r.match = p; r.preset = p.name; }
    }
    return [...types.entries()].map(([type, los]) => ({ type, loadouts: [...los.values()].sort((a, b) => b.count - a.count) }))
      .sort((a, b) => b.loadouts.reduce((s, l) => s + l.count, 0) - a.loadouts.reduce((s, l) => s + l.count, 0));
  }

  function totals(missions) {
    let timeMs = 0, credits = 0, standing = 0, succeeded = 0, steelPath = 0, alerts = 0;
    const fixedItems = {};   // itemType -> count, from fixed rewards (alerts) of missions that succeeded
    for (const m of missions || []) {
      if (m.durationMs > 0) timeMs += m.durationMs;
      credits += m.creditsReward || 0; standing += m.standingXp || 0;
      if (m.outcome === 'succeeded') succeeded++;
      if (m.steelPath) steelPath++;
      if (m.alert) alerts++;
      if (m.outcome === 'succeeded' && m.fixedReward) for (const it of m.fixedReward.items || []) fixedItems[it.itemType] = (fixedItems[it.itemType] || 0) + (it.count || 0);
    }
    return { count: (missions || []).length, timeMs, credits, standing, succeeded, steelPath, alerts, fixedItems };
  }

  // P2: rewards from the inventory snapshots around each mission (helper: Set-PantheonMissionAttribution).
  // Only 'full' missions (their own before/after snapshots) are added up; a shared window (AlecaFrame missed the
  // gap between missions) is counted once, apart, and never split between its missions.
  const delta = pair => (Number(pair && pair[1]) || 0) - (pair && pair[0] != null ? Number(pair[0]) : 0);
  function rewards(missions) {
    const full = {}, windows = new Map();
    let fullCount = 0;
    for (const m of missions || []) {
      if (m.confidence === 'full') {
        fullCount++;
        for (const [k, pair] of Object.entries(m.changes || {})) full[k] = (full[k] || 0) + delta(pair);
      } else if (m.confidence === 'shared-window' && m.snapshots) {
        const wk = m.snapshots.before + '|' + m.snapshots.after;
        if (!windows.has(wk)) windows.set(wk, { before: m.snapshots.before, after: m.snapshots.after, missions: m.windowMissions || 0, changes: m.changes || {} });
      }
    }
    const noSnapshot = (missions || []).filter(m => !m.confidence || m.confidence === 'no-snapshot').length;
    return { full, fullCount, windows: [...windows.values()], noSnapshot };
  }

  // The preset a mission was played with (R145). First the preset recorded with the inventory snapshot, when its
  // Warframe is the one EE.log says was used. Otherwise (no snapshot recorded a preset, which is every mission
  // before presets were recorded, or the active preset was a different one) the gear EE.log lists is matched
  // against the saved presets: the same Warframe, then as many of the same weapons as possible. Presets can be
  // changed after a mission, so a gear match is against the presets as they are now.
  // Returns { name, how: 'recorded' | 'gear' | 'closest', also: [other names that fit as well] } or null.
  const PRESET_SLOT = { SUIT_SLOT: 'frame', LONG_GUN_SLOT: 'primary', PISTOL_SLOT: 'secondary', MELEE_SLOT: 'melee', HEAVY_GUN_SLOT: 'archgun' };
  function presetMatch(m, presets) {
    const lo = m && m.loadout;
    if (lo && lo.preset && lo.preset.name && lo.matchesUsed !== false) return { name: lo.preset.name, how: 'recorded', also: [] };
    const used = ((m && m.used) || []).filter(e => e && e.itemId && PRESET_SLOT[e.slot]);
    const frame = used.find(e => e.slot === 'SUIT_SLOT');
    if (!frame || !(presets || []).length) return null;
    const weapons = used.filter(e => e.slot !== 'SUIT_SLOT');
    let best = [], bestScore = -1;
    for (const p of presets) {
      const items = (p && p.items) || {};
      if (!p || !p.name || items.frame !== frame.itemId) continue;
      const score = weapons.filter(e => items[PRESET_SLOT[e.slot]] === e.itemId).length;
      if (score > bestScore) { best = [p]; bestScore = score; } else if (score === bestScore) best.push(p);
    }
    if (!best.length) return null;
    // Among equal fits, the one recorded as active (if any) first, then by name.
    best.sort((a, b) => (b.id && lo && lo.preset && b.id === lo.preset.id ? 1 : 0) - (a.id && lo && lo.preset && a.id === lo.preset.id ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
    return { name: best[0].name, how: bestScore === weapons.length ? 'gear' : 'closest', also: best.slice(1).map(p => p.name) };
  }
  function presetOf(m, presets) {
    const p = presetMatch(m, presets);
    return p ? p.name : null;
  }
  function byPreset(missions, presets) {
    const map = new Map();
    for (const m of missions || []) {
      const p = presetOf(m, presets);
      if (!p) continue;
      if (!map.has(p)) map.set(p, { preset: p, count: 0, timeMs: 0, types: {} });
      const r = map.get(p); r.count++; if (m.durationMs > 0) r.timeMs += m.durationMs;
      const t = m.missionType || 'unknown'; r.types[t] = (r.types[t] || 0) + 1;
    }
    return [...map.values()].sort((a, b) => b.count - a.count || b.timeMs - a.timeMs);
  }

  // (s58, plan 40) What a mission's objective came to, from EE.log's mission scripts (helper: the `objective` of
  // a mission record): { kind: 'defense', waves, enemies, eximusPct } | { kind: 'disruption', conduitsStarted,
  // conduitsHeld, conduitsLost, demolysts, rounds, heldByRound: [held in round 1, 2, ...], score } |
  // { kind: 'spy', vaults, cracked, failed } |
  // { kind: 'cascade', pillars } (Void Cascade). Absent on other modes.
  // `extra` (the record's other parts): { endless: { rewards, rotations: ['A', 'A', 'B'], lastAtSec, rounds },
  // fissure: { relics: [game paths], rounds, rewards: [game paths] }, name: path -> name, arbitration: true when the
  // mission was an Arbitration (isArbitration) }.
  const plural = (n, one, many) => PantheonFormat.plural(n, one, many);   // (normalise step 8) format.js
  // Reward rotations an endless mode reached (the owner's wish, s58). Where the log writes each reward's rotation
  // (Survival, Excavation, Void Cascade, Void Armageddon, Alchemy: `endless.rotations`) those are counted as they
  // are. Otherwise: Defense gives a reward every 3 waves in the order A A B C, then again from A (two reward screens
  // in each of the owner's 6-wave runs, 2026-12-07); Disruption gives one each round, A A B, then C for every round
  // after. `waves` is the last wave the log saw start, so it counts as done only when the mission succeeded.
  // An Arbitration (`arb`, s58) pays A A B B, then C for every reward after (the wiki's Arbitrations and Mission
  // Rewards pages, 2026-12-08); Defense still every 3 waves there. Disruption keeps its own order in Arbitrations.
  // { A, B, C, last } or null when no reward was reached.
  // A mission record that was an Arbitration: its reward deck is the game's EliteAlertMissionRewards (the settings
  // block's randomizedItems on the owner's Ganymede run, 2026-12-07), or the mission name's suffix says so [?].
  // Disruption rewards: [round 1, 2, 3, 4 and on][conduits held 1..4 - 1].
  const DISRUPTION_TABLE = [['A', 'A', 'A', 'B'], ['A', 'A', 'B', 'B'], ['A', 'B', 'B', 'C'], ['B', 'B', 'C', 'C']];
  const isArbitration = m => !!m && (/EliteAlert/i.test(String(m.rewardDeck || '')) || /arbitration/i.test(String(m.mode || '')));
  function rotations(o, outcome, endless, arb) {
    const seen = endless && Array.isArray(endless.rotations) ? endless.rotations.filter(k => k === 'A' || k === 'B' || k === 'C') : [];
    if (seen.length) { const r = { A: 0, B: 0, C: 0, last: '' }; for (const k of seen) { r[k]++; r.last = k; } return r; }
    if (!o) return null;
    // (s58) Disruption by the wiki's table (Mission Rewards, "including Arbitrations variant", read 2026-12-08): each
    // round's reward goes by the round (1, 2, 3, 4 and on) and how many of its four conduits were held (1 to 4). A
    // round with none held gives none [?]. Records from before the helper kept `heldByRound` use the plain count below.
    if (o.kind === 'disruption' && Array.isArray(o.heldByRound) && o.heldByRound.length) {
      const r = { A: 0, B: 0, C: 0, last: '' };
      o.heldByRound.forEach((h, i) => {
        const held = Math.min(4, Math.max(0, Number(h) || 0));
        if (!held) return;
        const k = DISRUPTION_TABLE[Math.min(i, 3)][held - 1];
        r[k]++; r.last = k;
      });
      return r.last ? r : null;
    }
    let n = 0;
    if (o.kind === 'defense') n = Math.floor(Math.max(0, (o.waves || 0) - (outcome === 'succeeded' ? 0 : 1)) / 3);
    else if (o.kind === 'disruption') n = o.rounds || 0;
    if (!n) return null;
    const r = { A: 0, B: 0, C: 0, last: '' }, order = ['A', 'A', 'B', 'C'], arbOrder = ['A', 'A', 'B', 'B'];
    for (let i = 0; i < n; i++) {
      const k = o.kind === 'defense' ? (arb ? (i < 4 ? arbOrder[i] : 'C') : order[i % 4]) : (i < 4 ? order[i] : 'C');
      r[k]++; r.last = k;
    }
    return r;
  }
  const rotationText = (r, full) => !r ? '' : ' · rotation ' + r.last +
    (full ? ' (rewards: ' + ['A', 'B', 'C'].filter(k => r[k]).map(k => r[k] + ' ' + k).join(', ') + ')' : '');
  // A relic from its game path (T2VoidProjectionGyrePrimeABronze): the name the game data gives it, else its era;
  // with its refinement (Bronze = Intact, Silver = Exceptional, Gold = Flawless, Platinum = Radiant).
  // (normalise A, 2026-12-19) Both from the shared vocabulary (app/data/vocab.json), as the helper's live log reads them.
  const V = global.PantheonVocab || (typeof require === 'function' ? require('./vocab.js') : null);
  const REFINEMENT = V.map('relicRefinement', 'name');
  const ERA = {};
  for (const e of V.list('relicEra')) ERA[e.tier] = e.name;
  function relicName(path, name) {
    const leaf = String(path || '').split('/').pop(), m = /^T(\d)VoidProjection.*?(Bronze|Silver|Gold|Platinum)$/.exec(leaf);
    const own = name ? name(path) || name(String(path).replace(/(Bronze|Silver|Gold|Platinum)$/, 'Bronze')) : '';
    const base = own ? String(own).replace(/\s*\((Intact|Exceptional|Flawless|Radiant)\)$/, '') : m ? (ERA[m[1]] || 'Void') + ' relic' : leaf;
    return base + (m && REFINEMENT[m[2]] ? ' (' + REFINEMENT[m[2]] + ')' : '');
  }
  function fissureText(f, name) {
    if (!f || !(f.rounds || (f.relics || []).length)) return '';
    const own = (f.rewards || []).map(p => (name && name(p)) || String(p).split('/').pop());
    return 'Void Fissure: ' + plural(f.rounds || 0, 'relic round') + ((f.relics || []).length ? '; relics in the squad: ' + f.relics.map(p => relicName(p, name)).join(', ') : '') +
      (own.length ? '; your relic\'s rewards: ' + own.join(', ') : '');
  }
  function objectiveText(o, full, outcome, extra) {
    const x = extra || {}, rot = rotationText(rotations(o, outcome, x.endless, x.arbitration), full);
    const fis = full && x.fissure ? fissureText(x.fissure, x.name) : '';
    const tail = s => s + (fis ? (s ? '. ' : '') + fis : '');
    const kind = o && o.kind;
    // (s59) A Recall (Dark Refractory, MT_TAU_WAR): its objectives, the Primes and its finale (the mission's `tau`).
    if (x.tau) return tail(tauText(x.tau, full));
    // (s59) Bounties played in the mission (an open-world visit's `jobs`): each one's stages.
    if (x.jobs && x.jobs.length) return tail(x.jobs.map(j => jobText(j, full)).filter(Boolean).join('; '));
    if (kind === 'defense' && o.waves) return tail('Wave ' + o.waves + (full && o.enemies ? ' (' + plural(o.enemies, 'enemy', 'enemies') + ' sent in)' : '') + rot);
    if (kind === 'disruption') {
      const held = o.conduitsHeld || 0, started = Math.max(o.conduitsStarted || 0, held);
      if (started) {
        let t = held + ' of ' + plural(started, 'conduit') + ' held';
        if (full && o.conduitsLost) t += ' (' + o.conduitsLost + ' lost)';
        if (o.rounds) t += ', ' + plural(o.rounds, 'round');
        if (full && o.demolysts) t += ', ' + plural(o.demolysts, 'Demolyst') + ' killed';
        if (full && o.score != null) t += ', score ' + o.score;
        return tail(t + rot);
      }
    }
    if (kind === 'spy' && o.vaults) return tail(o.cracked + ' of ' + plural(o.vaults, 'vault') + ' cracked' + (o.failed ? ', ' + o.failed + ' failed' : ''));
    // Endless modes the log pays out in (Survival, Excavation, Void Cascade, Void Armageddon, Alchemy).
    const e = x.endless;
    if ((e && e.rewards) || (kind === 'cascade' && o.pillars)) {
      let t = e && e.rewards ? plural(e.rewards, 'reward') : '';
      if (e && e.rounds) t += ' in ' + plural(e.rounds, 'round');
      else if (full && e && e.lastAtSec) t += ', the last at ' + Math.floor(e.lastAtSec / 60) + ' min';
      if (kind === 'cascade' && o.pillars) t += (t ? ', ' : '') + plural(o.pillars, 'pillar') + ' used';
      return tail(t + rot);
    }
    return tail('');
  }  // Per kind, over the missions that carry one. Bigger squads face more enemies, so the owner keeps squad sizes
  // apart (s58): `objectivesBySquad` gives one set per squad size present, solo first.
  function objectivesBySquad(missions) {
    const has = m => m && ((m.objective && m.objective.kind) || (m.endless && m.endless.rewards));
    const sizes = [...new Set((missions || []).filter(has).map(m => m.squadMax || 1))].sort((a, b) => a - b);
    return sizes.map(size => ({ size, label: size <= 1 ? 'Solo' : 'Squad of ' + size, obj: objectives(missions.filter(m => m && (m.squadMax || 1) === size)) }))
      .filter(g => Object.keys(g.obj).length);
  }
  function objectives(missions) {
    const out = {};
    for (const m of missions || []) {
      // (s58) Rewards paid out in the endless modes the log counts them in, per mission type (not Defense and
      // Disruption, whose own lines say more): { runs, rewards, bestRewards }.
      const e = m && m.endless;
      if (e && e.rewards && m.missionType) {
        const all = out.endless || (out.endless = {}), r = all[m.missionType] || (all[m.missionType] = { runs: 0, rewards: 0, bestRewards: 0 });
        r.runs++; r.rewards += e.rewards; if (e.rewards > r.bestRewards) r.bestRewards = e.rewards;
      }
      const o = m && m.objective;
      if (!o || !o.kind) continue;
      if (o.kind === 'cascade' && o.pillars) {
        const r = out.cascade || (out.cascade = { runs: 0, bestPillars: 0 });
        r.runs++; if (o.pillars > r.bestPillars) r.bestPillars = o.pillars;
        continue;
      }
      if (o.kind === 'defense' && o.waves) {
        const r = out.defense || (out.defense = { runs: 0, bestWave: 0, waves: 0, enemies: 0 });
        r.runs++; r.waves += o.waves; r.enemies += o.enemies || 0; if (o.waves > r.bestWave) r.bestWave = o.waves;
      } else if (o.kind === 'disruption' && (o.conduitsStarted || o.conduitsHeld)) {
        const r = out.disruption || (out.disruption = { runs: 0, started: 0, held: 0, demolysts: 0, rounds: 0, bestScore: null });
        r.runs++; r.held += o.conduitsHeld || 0; r.started += Math.max(o.conduitsStarted || 0, o.conduitsHeld || 0);
        r.demolysts += o.demolysts || 0; r.rounds += o.rounds || 0;
        if (o.score != null && (r.bestScore == null || o.score > r.bestScore)) r.bestScore = o.score;
      } else if (o.kind === 'spy' && o.vaults) {
        const r = out.spy || (out.spy = { runs: 0, vaults: 0, cracked: 0, failed: 0 });
        r.runs++; r.vaults += o.vaults; r.cracked += o.cracked || 0; r.failed += o.failed || 0;
      }
    }
    if (out.defense) out.defense.avgWave = Math.round(out.defense.waves / out.defense.runs * 10) / 10;
    return out;
  }

  // (s59) A Recall run in words: "10 of 11 objectives, Mesa Prime fought, finale won in 5 rounds"; in full also the
  // Primes met and the Focus upgrades. t: a mission's `tau` (helper/Pantheon.EeLog.psm1).
  function tauSteps(t) {
    return ((t && t.objectives) || []).map(o => ({ name: String(o.kind || '').replace(/([a-z])([A-Z])/g, '$1 $2'), done: !!o.doneAt,
      seconds: o.doneAt != null && o.startedAt != null ? Math.round((o.doneAt - o.startedAt) / 1000) : null, primes: (o.primes || []).map(tauPrime) }));
  }
  function tauPrime(p) { return String(p || '').replace(/Prime$/, ' Prime'); }
  function tauText(t, full) {
    if (!t) return '';
    const steps = tauSteps(t), done = steps.filter(x => x.done).length, parts = [];
    if (steps.length) parts.push(done + ' of ' + plural(steps.length, 'objective'));
    const fought = (t.primeFights || []).length;
    const met = [...new Set(steps.flatMap(x => x.primes))];
    if (full && met.length) parts.push('Primes met: ' + met.join(', '));
    else if (fought) parts.push(plural(fought, 'Prime') + ' fought');
    const f = t.finale;
    if (f && (f.rounds || []).length) parts.push('finale ' + (f.completeAt ? 'won' : 'reached') + ' in ' + plural(f.rounds.length, 'round'));
    if (full && t.focusUpgrades) parts.push(plural(t.focusUpgrades, 'Focus upgrade') + (t.upgrade ? ' (' + String(t.upgrade).replace(/^.*\/TauBattle|Upgrade$/g, '') + ')' : ''));
    return parts.join(', ');
  }

  // (s59) A bounty as the game's log gives it (a mission's `jobs`, helper/Pantheon.EeLog.psm1): its name in the
  // game's capitals made readable, the open-world hub, and each stage's objective, time, bonus and standing.
  const HUBS = [[/Solaris/i, 'Fortuna'], [/Cetus/i, 'Cetus'], [/Deimos|Necralisk|InfestedMicroplanet/i, 'Necralisk'], [/Zariman/i, 'Chrysalith'], [/EntratiLab/i, 'Sanctum Anatomica'], [/Hollvania|1999/i, 'Höllvania']];
  function jobHub(hub) { const h = HUBS.find(([rx]) => rx.test(String(hub || ''))); return h ? h[1] : (hub || null); }
  function jobTitle(name) {
    return String(name || '').toLowerCase().replace(/(^|[\s(\-'"])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/'S\b/g, "'s");
  }
  const STAGE_NAMES = { BaseSpy: 'Spy', ResourceCapture: 'Resource Capture', DroneDefense: 'Drone Defense' };
  function jobStageName(kind) { return STAGE_NAMES[kind] || String(kind || '').replace(/([a-z])([A-Z])/g, '$1 $2'); }
  function jobSteps(j) {
    let before = 0;
    return ((j && j.stages) || []).map(s => {
      const from = s.startedAt != null ? s.startedAt : s.primedAt;
      const gained = s.standing != null ? s.standing - before : null;
      if (s.standing != null) before = s.standing;
      return { name: jobStageName(s.kind), kind: s.kind, done: s.status === 'succeeded', failed: s.status === 'failed', status: s.status || null,
        seconds: s.doneAt != null && from != null ? Math.round((s.doneAt - from) / 1000) : null,
        travel: s.startedAt != null && s.primedAt != null ? Math.round((s.startedAt - s.primedAt) / 1000) : null,
        bonus: s.bonus == null ? null : !!s.bonus, standing: s.standing != null ? s.standing : null, gained };
    });
  }
  function jobText(j, full) {
    if (!j) return '';
    const steps = jobSteps(j), done = steps.filter(s => s.done).length, bonus = steps.filter(s => s.bonus).length;
    const head = jobTitle(j.name) || 'Bounty', parts = [];
    if (steps.length) parts.push(done + ' of ' + plural(steps.length, 'stage') + (bonus ? ', ' + bonus + ' bonus' + PantheonFormat.word(bonus, '', 'es') : ''));
    if (full && steps.length) parts.push(steps.map(s => s.name + (s.seconds != null ? ' ' + Math.floor(s.seconds / 60) + ':' + String(s.seconds % 60).padStart(2, '0') : '') + (s.failed ? ' (failed)' : '')).join(', '));
    if (full && j.standing) parts.push(Number(j.standing).toLocaleString(PantheonFormat.locale()) + ' standing');
    return parts.length ? head + ': ' + parts.join('; ') : head;
  }

  const api = { jobHub, jobTitle, jobStageName, jobSteps, jobText, tauSteps, tauPrime, tauText, filter, newest, byType, preferredType, soloSquad, usage, loadoutOf, loadoutsByType, totals, isSolo, rewards, presetOf, presetMatch, byPreset, delta, objectiveText, objectives, objectivesBySquad, rotations, relicName, fissureText, isArbitration };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPlay = api;
})(typeof window !== 'undefined' ? window : globalThis);
