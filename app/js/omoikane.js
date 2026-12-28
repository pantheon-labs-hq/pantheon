// Omoikane: counsel. What to do next for your goals and why, the goals compared, and whether another order would let
// more of them be built now. Uses main.js helpers (el, api, postJson, account, currentAccountMeta, catalogue,
// catalogueById, gameFiles, catalogueBuild, dropIndex, show), ganesha.js (the goals, the recipe index, the shops'
// offers, names), kairos.js (what the world offers now), seshat.js (the history, for the pace of your credits) and
// the engines PantheonOmoikane, PantheonGoals, PantheonSeshat, PantheonDrops. It changes nothing by itself: the one
// button that writes is "Use this order", which reorders the goals as Ganesha's Up and Down do.
'use strict';

let omoikaneMessage = '';
let omoikaneBuild = '';        // the build the upgrade ladder is shown for ('' = none picked): 's|<saved id>' or 'e|<item id>|<config>'
let omoikaneBench = 'sp';      // what the ladder measures: 'burst' (burst damage, no enemy), 'sp' (a Steel Path Heavy Gunner) or 'sps' (the same with status effects)
const omoikaneBenchOf = key => key === 'sp' || key === 'sps' ? { name: 'Heavy Gunner', level: 200, steelPath: true, status: key === 'sps' } : null;
let omoikaneWikiAsked = false;
// (2026-12-19, robustness walk) When the saved builds were last asked for: asked again only 15 s after a read that
// failed (it leaves forgeBuilds null). Asked at every drawing, each answer drew the page again, so with the helper not
// answering it never rested.
let omoikaneBuildsAskedAt = 0;
const OMOIKANE_BUILDS_RETRY_MS = 15000;
function omoikaneAskBuilds() {
  if (typeof forgeBuilds === 'undefined' || forgeBuilds !== null || typeof loadForgeBuilds !== 'function') return;
  if (omoikaneBuildsAskedAt && Date.now() - omoikaneBuildsAskedAt < OMOIKANE_BUILDS_RETRY_MS) return;
  omoikaneBuildsAskedAt = Date.now();
  loadForgeBuilds().then(() => { if (forgeBuilds !== null) omoikaneRedraw(); else setTimeout(omoikaneRedraw, OMOIKANE_BUILDS_RETRY_MS + 50); });
}
const OMOIKANE_PAGE = { have: 'ganesha', ready: 'ganesha', order: 'ganesha', parts: 'ganesha', buy: 'ganesha', world: 'kairos', credits: 'seshat', closest: 'ganesha', mastery: 'lugh', coming: 'ganesha' };
const OMOIKANE_PAGE_NAME = { ganesha: 'Ganesha', kairos: 'Kairos', seshat: 'Seshat', lugh: 'Lugh' };

function omoikaneRedraw() { if (typeof current !== 'undefined' && current === 'omoikane') { const main = document.getElementById('main'); swapMain(main, renderOmoikane(), 'omoikane'); } }

// ---------- The upgrade ladder ----------
// The builds a ladder can be made for: the builds saved in Hephaestus and the configs on your own weapons.
function omoikaneBuildList(idx) {
  const out = [];
  for (const b of (typeof forgeBuilds !== 'undefined' && forgeBuilds) || []) { const w = idx.byId.get(b.weapon); if (w) out.push({ key: 's|' + b.id, label: (b.name || w.name) + ' (saved)', weapon: w, saved: b }); }
  if (account) {
    for (const a of account.arsenal || []) {
      if (!/^(LongGuns|Pistols|Melee)$/.test(a.source) || !a.builds || !a.builds.length || !a.id) continue;
      const w = idx.byId.get(forgeRecordId(a));
      if (!w) continue;
      for (const cfg of a.builds) out.push({ key: 'e|' + a.id + '|' + cfg.config, label: w.name + ' (your config ' + CONFIG_LETTERS[cfg.config] + (cfg.name ? ', ' + cfg.name : '') + ')', weapon: w, owned: a, cfg });
    }
  }
  return out.sort((x, y) => x.label.localeCompare(y.label));
}
// (2026-12-27) A short mark of what these builds are made of: when each saved one was kept, and what is fitted on your own
// items. Omoikane, Thoth and Athena work a build out again when it changes; they went by the number of mods and items you
// own, so a build saved again, or a weapon fitted anew in the game, kept its old figures until that number changed.
const omoikaneMarks = new WeakMap();   // the account -> its mark (made once for each copy of the account)
function omoikaneAccountMark() {
  if (!account) return 'none';
  let mark = omoikaneMarks.get(account);
  if (mark === undefined) {
    const text = JSON.stringify([(account.arsenal || []).map(a => (a.builds && a.builds.length ? [a.id, a.type, a.rank, a.features, a.polarized, a.valence, a.incarnon, a.skillTree, a.shards, a.builds] : a.type)), (account.mods || []).map(m => [m.type, m.rank])]);
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    mark = text.length.toString(36) + (h >>> 0).toString(36);
    omoikaneMarks.set(account, mark);
  }
  return mark;
}
function omoikaneBuildsMark(list) { return omoikaneAccountMark() + '|' + list.map(e => e.key + (e.saved ? ':' + (e.saved.savedAt || '') : '')).join(','); }
// A config on an owned weapon in the saved shape, read the way Hephaestus reads it; the build on Hephaestus's
// screen is put back afterwards.
function omoikaneEquippedSaved(idx, entry) {
  const keep = JSON.stringify(forge);
  try {
    forge.frameArcanes = [null, null];
    forge.conditions = { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {} };
    forgeFromEquipped(idx, entry.weapon, entry.owned, entry.cfg);
    forge.weaponId = entry.weapon.uniqueName;
    return forgeToSaved();
  } finally { Object.assign(forge, JSON.parse(keep)); }
}
// The mod capacity a build leaves over, worked out as Hephaestus's bench does it (PantheonCapacity): the slot
// polarities, the stance and the riven come from the saved shape; the ranks from the engine build being tried.
// Returns { room(build), about: { rank, doubled, owned } }.
function omoikaneRoom(idx, entry, saved) {
  const C = PantheonCapacity, w = entry.weapon;
  const owned = entry.owned || (account && forgeOwnedFor(w)) || null;
  const rivenType = forgeRivenType(idx, w);
  const pol = saved.polarities || { mods: [], exilus: '', stance: '' };
  const doubled = owned ? (owned.features || []).includes('Catalyst/Reactor') : true;
  const rank = owned ? owned.rank : 30;
  const stance = saved.stance && idx.stanceById.get(saved.stance.id) ? { mod: idx.stanceById.get(saved.stance.id), rank: saved.stance.rank, polarity: pol.stance } : null;
  const room = b => {
    const slots = (saved.mods || []).map((s, i) => !s ? null : /\/Randomized\//.test(s.id)
      ? { mod: { baseDrain: rivenType && typeof rivenType.baseDrain === 'number' ? rivenType.baseDrain : 10, polarity: (saved.riven && saved.riven.polarity) || '' }, rank: saved.riven ? saved.riven.rank : 0, polarity: (pol.mods || [])[i] }
      : (b.mods[i] ? { mod: b.mods[i].mod, rank: b.mods[i].rank, polarity: (pol.mods || [])[i] } : null));
    if (b.exilus) slots.push({ mod: b.exilus.mod, rank: b.exilus.rank, polarity: pol.exilus });
    if (stance) slots.push(stance);
    return C.capacity({ rank, masteryRank: account && account.summary ? account.summary.mr : 0, doubled, slots }).remaining;
  };
  return { room, about: { rank, doubled, owned: !!owned } };
}

function omoikaneLadderSection() {
  const kids = [el('h2', {}, 'Rank up next')];
  const lead = 'For one weapon build: which mod to rank up next, in order of damage gained for each Endo spent.';
  if (typeof buildForgeIndex !== 'function' || typeof ledgerTools !== 'function') return el('section', { class: 'section' }, ...kids, el('p', { class: 'dim' }, 'The build engine is not loaded.'));
  if (!wiki) { if (!omoikaneWikiAsked) { omoikaneWikiAsked = true; loadWiki().then(omoikaneRedraw); } return el('section', { class: 'section' }, ...kids, el('p', { class: 'dim' }, 'Reading the tables\u2026')); }
  omoikaneAskBuilds();
  const idx = buildForgeIndex();
  const list = omoikaneBuildList(idx);
  kids.push(el('p', { class: 'dim' }, lead));
  if (!list.length) { kids.push(el('p', { class: 'dim' }, 'No builds yet: save one in Hephaestus, or load your account in Inventory to use the builds on your own weapons.')); return el('section', { class: 'section' }, ...kids); }
  const pickBuild = el('select', { class: 'field', 'aria-label': 'The build to make a ladder for' }, el('option', { value: '' }, 'Choose a build (' + list.length + ')'), ...list.map(b => el('option', { value: b.key }, b.label)));
  pickBuild.value = list.some(b => b.key === omoikaneBuild) ? omoikaneBuild : '';
  pickBuild.addEventListener('change', () => { omoikaneBuild = pickBuild.value; omoikaneRedraw(); });
  const pickBench = el('select', { class: 'field', 'aria-label': 'What the ladder measures' }, el('option', { value: 'sp' }, 'Against a Steel Path Heavy Gunner, level 200'), el('option', { value: 'sps' }, 'The same, with status effects (slower)'), el('option', { value: 'burst' }, 'Burst damage, no enemy'));
  pickBench.value = omoikaneBench;
  pickBench.addEventListener('change', () => { omoikaneBench = pickBench.value; omoikaneRedraw(); });
  kids.push(el('p', {}, pickBuild, ' ', pickBench));
  const entry = list.find(b => b.key === omoikaneBuild);
  if (!entry) return el('section', { class: 'section' }, ...kids);

  let result = null, problem = '', cap = null;
  try {
    const saved = entry.saved || omoikaneEquippedSaved(idx, entry);
    const build = ledgerEngineBuild(idx, entry.weapon, saved);
    const tools = ledgerTools(entry.weapon);
    const bench = omoikaneBenchOf(omoikaneBench);
    if (bench && !tools.evaluate(build, bench)) problem = 'The enemy table does not list a Heavy Gunner, so choose burst damage.';
    else {
      cap = typeof PantheonCapacity !== 'undefined' ? omoikaneRoom(idx, entry, saved) : null;
      result = PantheonOmoikane.ladder(build, b => tools.evaluate(b, bench) || { dps: 0 }, { endoHeld: account && account.summary ? account.summary.endo : null, room: cap ? cap.room : null });
    }
  } catch (e) { problem = { text: 'Couldn\'t work out this build.', detail: e && e.message ? e.message : String(e) }; }
  if (problem) { kids.push(plainStatus(problem)); return el('section', { class: 'section' }, ...kids); }

  const share = x => (Math.round(x * 1000) / 10).toLocaleString(PantheonFormat.locale()) + '%';
  const where = l => (l.slot === 'exilus' ? 'Exilus' : 'slot ' + (l.index + 1));
  const endoHeld = account && account.summary ? account.summary.endo : null;
  if (cap && result.capacity.start != null) {
    kids.push(el('p', {}, 'Capacity: ' + result.capacity.start + ' left over now' + (result.lines.length ? ', ' + result.capacity.end + ' after every step' : '') + '. '
      + (cap.about.owned ? 'Your weapon is rank ' + cap.about.rank + (cap.about.doubled ? ' with a Catalyst.' : ' without a Catalyst.') : 'You do not own this weapon, so rank 30 with a Catalyst is assumed.')
      + (result.capacity.start < 0 ? ' The build is already over its capacity as Pantheon reads it, so no rank is offered.' : '')));
  }
  if (!result.lines.length) kids.push(el('p', {}, result.blocked.length ? 'No rank-up fits the capacity that is left.' : result.flat.length || result.skipped.length ? 'No rank-up adds damage here.' : 'Every mod in this build is at its top rank.'));
  else {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Step'), el('th', {}, 'Rank up'), el('th', {}, 'Gain'), el('th', {}, 'Endo'), el('th', {}, 'Credits'), el('th', {}, 'Endo so far'), el('th', {}, 'Gain so far')));
    result.lines.forEach((l, i) => t.append(el('tr', {}, el('td', {}, String(i + 1)), el('td', {}, l.mod.name + ' ' + l.from + ' \u2192 ' + l.to + ' ', el('span', { class: 'dim' }, '(' + where(l) + ')')),
      el('td', {}, '+' + share(l.gain)), el('td', {}, ganeshaNumber(l.endo)), el('td', {}, ganeshaNumber(l.credits)),
      el('td', {}, ganeshaNumber(l.totalEndo) + (l.affordable === false ? ' (more than you hold)' : '')), el('td', {}, '+' + share(l.totalGain)))));
    const last = result.lines[result.lines.length - 1];
    const can = result.lines.filter(l => l.affordable).length;
    // (Redesign, s57) The steps as bars of what each gains, in the order to spend; the ones your Endo does not reach
    // yet are dimmed. The totals as figures; the table under a box.
    if (typeof PantheonCharts !== 'undefined') {
      kids.push(el('div', { class: 'figures' },
        el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'All of it'), el('div', { class: 'figure-value' }, '+' + share(last.totalGain)), el('div', { class: 'figure-note' }, result.lines.length + PantheonFormat.word(result.lines.length, ' step', ' steps'))),
        el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Endo'), el('div', { class: 'figure-value' }, ganeshaNumber(last.totalEndo)), el('div', { class: 'figure-note' }, ganeshaNumber(last.totalCredits) + ' credits')),
        endoHeld == null ? null : el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'You hold'), el('div', { class: 'figure-value' }, ganeshaNumber(endoHeld)), el('div', { class: 'figure-note' }, can === result.lines.length ? 'pays for every step' : can ? 'pays for the first ' + can : 'pays for none yet'))),
        PantheonCharts.bars(result.lines.map((l, i) => ({ label: (i + 1) + '. ' + l.mod.name + ' ' + l.from + '→' + l.to, value: l.gain, text: '+' + share(l.gain) + ' · ' + ganeshaNumber(l.endo) + ' Endo' + (l.affordable === false ? ' (not yet)' : ''), colour: l.affordable === false ? 'var(--track)' : undefined })), { label: 'What each rank-up gains, in the order to spend' }),
        plainDetails('omoikane.ladderTable', 'As a table, with credits and the running totals', el('div', { class: 'table-wrap' }, t)));
    } else kids.push(el('div', { class: 'table-wrap' }, t));
    kids.push(el('p', {}, 'All of it: +' + share(last.totalGain) + ' for ' + ganeshaNumber(last.totalEndo) + ' Endo and ' + ganeshaNumber(last.totalCredits) + ' credits.'
      + (endoHeld == null ? '' : ' You hold ' + ganeshaNumber(endoHeld) + ' Endo, which pays for ' + (can === result.lines.length ? 'every step.' : can ? 'the first ' + can + PantheonFormat.word(can, ' step.', ' steps.') : 'none of the steps yet.'))));
  }
  if (result.blocked.length) kids.push(el('p', {}, el('b', {}, 'Would gain, but does not fit: '), result.blocked.map(b => b.mod.name + ' ' + b.from + ' \u2192 ' + (b.from + 1) + ' (+' + share(b.gain) + ', ' + b.short + ' capacity short)').join(', ')
    + '. A Forma of the mod\'s polarity on its slot, or on another slot, makes the room.'));
  if (result.flat.length) kids.push(el('p', { class: 'dim' }, 'Can still go up, but adds no damage here: ' + result.flat.map(f => f.mod.name + ' ' + f.from + ' \u2192 ' + f.top + ' (' + ganeshaNumber(f.endo) + ' Endo)').join(', ') + '. They may still help with ' + (omoikaneBench === 'sps' ? 'handling, range and the like.' : 'status, reload, range and the like.')));
  if (result.skipped.length) kids.push(el('p', { class: 'dim' }, 'Left out: ' + result.skipped.map(s => s.mod.name + ' (' + s.why + ')').join(', ') + '.'));
  kids.push(plainDetails('omoikane.ladder', 'How we worked it out', el('p', { class: 'dim' }, 'One rank at a time, the rank that gains most for its Endo is taken first, so the list is the order to spend in. A rank costs 10 Endo times the mod\'s rarity, doubling with each rank already on it, and 48.3 credits for each Endo. The ranks are the ones in the build, which for your own weapons are your real ones. A rank that does not fit the capacity is never offered; capacity is worked out as on Hephaestus\'s bench (a mod in a slot of its own polarity drains half). For a slot your Forma never touched, Pantheon knows the polarity only where the wiki lists the weapon\'s own, so the capacity can read a little low. Not covered: arcanes, which rank up with copies and not Endo.')));
  return el('section', { class: 'section' }, ...kids);
}

// ---------- Synergies and conflicts ----------
// For the build chosen in the ladder, against the same measure: which fitted pairs lift each other or work
// against each other (measured), and the rules of PantheonOmoikane.interplay.
function omoikaneInterplaySection() {
  const kids = [el('h2', {}, 'Synergies and conflicts')];
  const wrap = () => el('section', { class: 'section' }, ...kids);
  if (typeof buildForgeIndex !== 'function' || typeof ledgerTools !== 'function' || !wiki) return wrap();
  const idx = buildForgeIndex();
  const entry = omoikaneBuildList(idx).find(b => b.key === omoikaneBuild);
  if (!entry) { kids.push(el('p', { class: 'dim' }, 'Choose a build under Rank up next: the same build is checked here for mods that lift each other or work against each other.')); return wrap(); }
  const bench = omoikaneBenchOf(omoikaneBench);
  let r = null;
  try {
    const saved = entry.saved || omoikaneEquippedSaved(idx, entry);
    const build = ledgerEngineBuild(idx, entry.weapon, saved);
    const tools = ledgerTools(entry.weapon);
    const enemy = bench && wiki.enemies ? wiki.enemies[bench.name] : null;
    if (bench && !enemy) { kids.push(el('p', { role: 'status' }, 'The enemy table does not list a Heavy Gunner, so choose burst damage.')); return wrap(); }
    r = PantheonOmoikane.interplay(build, b => tools.evaluate(b, bench) || { dps: 0 }, {
      effectsOf: s => PantheonWeapon.modEffects(s.mod, s.rank),
      target: enemy ? { name: bench.name, faction: PantheonWeapon.scaleEnemy(enemy, bench.level, bench.steelPath).faction } : null,
      damageTypes: wiki.damage, typeMultiplier: PantheonWeapon.typeMultiplier, baneFor: PantheonWeapon.baneFor,
      statusCounted: !!(bench && bench.status && typeof PantheonStatus !== 'undefined')
    });
  } catch (e) { kids.push(plainStatus({ text: 'Couldn\'t work out this build.', detail: e && e.message ? e.message : String(e) })); return wrap(); }
  const share = x => (Math.round(x * 1000) / 10).toLocaleString(PantheonFormat.locale()) + '%';
  const against = bench ? 'against a Steel Path Heavy Gunner' + (bench.status ? ', with status effects' : '') : 'in burst damage';
  const mark = { bad: '✗', warn: '!', good: '✓', info: 'i' };
  const lifts = r.pairs.filter(p => p.kind === 'lift'), overlaps = r.pairs.filter(p => p.kind === 'overlap');
  const bad = r.findings.filter(f => f.level === 'bad').length, warn = r.findings.filter(f => f.level === 'warn').length + overlaps.length;
  const good = r.findings.filter(f => f.level === 'good').length + lifts.length;
  // (Redesign, s57) The verdict as a pill and the counts as tiles; the findings as rows edged by their level.
  kids.push(el('p', { class: 'th-verdict' }, el('span', { class: 'th-pill ' + (bad ? 'th-bad' : warn ? 'th-warn' : 'th-fine') }, bad ? bad + ' conflict' + PantheonFormat.s(bad) + ' to fix' : warn ? warn + ' thing' + PantheonFormat.s(warn) + ' working against each other' : 'No conflicts found'),
    el('span', { class: 'dim' }, entry.label + ', ' + against + '.')));
  kids.push(el('div', { class: 'figures th-tiles' },
    el('div', { class: 'figure th-tile th-bad' }, el('div', { class: 'figure-name' }, 'Conflicts'), el('div', { class: 'figure-value' }, String(bad))),
    el('div', { class: 'figure th-tile th-warn' }, el('div', { class: 'figure-name' }, 'Working against each other'), el('div', { class: 'figure-value' }, String(warn))),
    el('div', { class: 'figure th-tile th-fine' }, el('div', { class: 'figure-name' }, 'Synergies'), el('div', { class: 'figure-value' }, String(good)))));
  const LEVEL_CLASS = { bad: 'th-bad', warn: 'th-warn', good: 'th-fine', info: '' };
  if (r.findings.length) kids.push(el('ul', { class: 'om-findings' }, ...r.findings.map(f => el('li', { class: 'th-card ' + (LEVEL_CLASS[f.level] || '') }, el('b', {}, mark[f.level] + ' ' + f.title + '. '), f.why))));
  // (Redesign, s57) Each pair as a card: the two mods, how much more (or less) they do together large, why.
  const pairRows = (list, head) => el('div', { class: 'cov-cards' }, ...list.slice(0, 6).map(p => el('section', { class: 'figure cov-card' + (p.factor < 1 ? ' cov-gap' : ' lugh-full') },
    el('div', { class: 'figure-name' }, p.a + ' + ' + p.b),
    el('div', { class: 'hero-num' }, el('b', {}, '×' + (Math.round(p.factor * 100) / 100).toFixed(2)), el('span', {}, head.toLowerCase())),
    el('div', { class: 'figure-note' }, p.a + ' adds +' + share(p.withOther) + ' beside ' + p.b + ', +' + share(p.withoutOther) + ' without it'),
    el('div', { class: 'figure-note' }, p.why || 'found by testing the pair'))));
  if (lifts.length) kids.push(el('h3', {}, 'Pairs that lift each other'), pairRows(lifts, 'Together'));
  if (overlaps.length) kids.push(el('h3', {}, 'Pairs that work against each other'), pairRows(overlaps, 'Together'));
  if (!r.findings.length && !r.pairs.length) kids.push(el('p', { class: 'dim' }, 'Nothing in this build lifts or holds back anything else by more than 10%.'));
  kids.push(el('p', { class: 'dim' }, '"×1.22" means each mod does 1.22 times as much with the other fitted.'));
  kids.push(plainDetails('omoikane.pairs', 'How we worked it out', el('p', { class: 'dim' }, 'Each pair is tested: the build is worked out with both, with either and with neither, so "×1.22" means each of the two multiplies the damage 1.22 times as much with the other fitted as without it. Mods that raise the same stat add together, which is how the game stacks them, so such pairs are not listed as working against each other; elemental mods count as one stat, as they add to one pool. The rules check what the game forbids or wastes (Acuity and multishot, faction mods, combo, sets) and the pairings the codex names (critical chance and damage, statuses per type, merged elements, Viral with Slash). Status effects (damage over time, Blast, and what stacks do to the next hits) count only in the measure with status effects, which also counts reloads. Each slot on its own, and damage types against the target, are on Thoth\'s scales in Hephaestus.')));
  return wrap();
}

// ---- Compare builds (plan 27 item 2, s50): two to four of your weapon builds in columns ----
// The builds are Athena's list (saved builds and the configs on your own weapons); the numbers are the ledger's
// measures and the time to kill each faction's enemy at the level set here. The best of each row is marked.
const OMOIKANE_COMPARE_MAX = 4;
const omoikaneCompare = { picks: [], level: 200, steelPath: true, key: '', cols: null };
function omoikaneCompareMeasure(idx, entry, targets) {
  const values = {};
  try {
    const build = ledgerEngineBuild(idx, entry.weapon, entry.saved || omoikaneEquippedSaved(idx, entry)), tools = ledgerTools(entry.weapon);
    const own = tools.evaluate(build, null), bare = tools.evaluate(tools.bare(build), null), r = (own && own.result) || {};
    values.burst = own ? own.dps : null;
    values.sustained = r.sustainedDps == null ? values.burst : r.sustainedDps;
    values.gain = own && bare && bare.dps > 0 ? own.dps / bare.dps : null;
    values.crit = r.critChance == null ? null : r.critChance; values.critMult = r.critMultiplier == null ? null : r.critMultiplier; values.status = r.statusChance == null ? null : r.statusChance;
    targets.forEach((t, i) => {
      try {
        const ev = tools.evaluate(build, { name: t.name, level: omoikaneCompare.level, steelPath: omoikaneCompare.steelPath });
        const e = PantheonWeapon.scaleEnemy(wiki.enemies[t.name], omoikaneCompare.level, omoikaneCompare.steelPath), hp = (Number(e.health) || 0) + (Number(e.shield) || 0);
        values['ttk' + i] = ev && ev.dps > 0 && hp > 0 ? hp / ev.dps : null;
      } catch (e) { values['ttk' + i] = null; }
    });
  } catch (e) { /* a build the maths cannot work out shows no numbers */ }
  return { label: entry.label, entry, values };
}
function omoikaneCompareSection() {
  const kids = [el('h2', {}, 'Compare builds')];
  const wrap = () => el('section', { class: 'section' }, ...kids);
  if (typeof ledgerTools !== 'function' || typeof PantheonOmoikane === 'undefined' || !PantheonOmoikane.compare || !wiki || !wiki.enemies) { kids.push(el('p', { class: 'dim' }, 'The build measures are not loaded.')); return wrap(); }
  const idx = buildForgeIndex(), list = omoikaneBuildList(idx), C = omoikaneCompare;
  omoikaneAskBuilds();
  kids.push(el('p', { class: 'dim' }, 'Put two to four of your weapon builds side by side: builds saved in Hephaestus and the configs on your own weapons. The best number of each row is marked.'));
  if (list.length < 2) { kids.push(el('p', { role: 'status' }, 'You need at least two builds to compare. Save builds in Hephaestus, or load your account in Inventory.')); return wrap(); }
  C.picks = C.picks.filter(k => list.some(e => e.key === k)).slice(0, OMOIKANE_COMPARE_MAX);
  const redraw = () => { C.key = ''; omoikaneRedraw(); };
  const add = el('select', { class: 'field', 'aria-label': 'Add a build to compare' }, el('option', { value: '' }, C.picks.length >= OMOIKANE_COMPARE_MAX ? 'Four builds is the most' : 'Add a build\u2026'),
    ...list.filter(e => !C.picks.includes(e.key)).map(e => el('option', { value: e.key }, e.label)));
  if (C.picks.length >= OMOIKANE_COMPARE_MAX) add.disabled = true;
  add.addEventListener('change', () => { if (add.value) { C.picks.push(add.value); redraw(); } });
  const lvl = el('input', { class: 'field field-small', type: 'number', min: '1', max: '9999', value: String(C.level), 'aria-label': 'Enemy level' });
  lvl.addEventListener('change', () => { C.level = Math.max(1, Math.min(9999, Math.round(Number(lvl.value) || 100))); redraw(); });
  const sp = el('input', { type: 'checkbox' }); sp.checked = C.steelPath;
  sp.addEventListener('change', () => { C.steelPath = sp.checked; redraw(); });
  kids.push(el('p', {}, add, ' ', typeof clearSelection === 'function' ? clearSelection('omoikane-compare') : null), el('p', {}, 'Enemies at level ', lvl, ' ', el('label', {}, sp, ' Steel Path')));
  if (C.picks.length < 2) { kids.push(el('p', { role: 'status' }, C.picks.length ? 'Add one more build to compare with ' + list.find(e => e.key === C.picks[0]).label + '.' : 'Pick two builds to start.')); return wrap(); }
  const targets = PLANNER_TARGETS.filter(t => wiki.enemies[t.name]);
  const key = [catalogueBuild, C.picks.join(','), C.level, C.steelPath, omoikaneBuildsMark(C.picks.map(k => list.find(e => e.key === k)).filter(Boolean))].join('|');
  if (C.key !== key) { C.key = key; C.cols = C.picks.map(k => omoikaneCompareMeasure(idx, list.find(e => e.key === k), targets)); }
  const n0 = x => Math.round(x).toLocaleString(PantheonFormat.locale()), p1 = x => (Math.round(x * 1000) / 10).toLocaleString(PantheonFormat.locale()) + '%';
  const time = s => (s < 10 ? Math.round(s * 10) / 10 + ' s' : s < 60 ? Math.round(s) + ' s' : s < 600 ? Math.round(s / 6) / 10 + ' min' : 'over 10 min');
  const metrics = [
    { key: 'burst', label: 'Damage a second, magazine full', better: 'high', show: n0 }, { key: 'sustained', label: 'Damage a second, reloads counted', better: 'high', show: n0 },
    { key: 'gain', label: 'What the mods multiply the bare weapon by', better: 'high', show: x => '\u00d7' + (Math.round(x * 10) / 10).toLocaleString(PantheonFormat.locale()) },
    { key: 'crit', label: 'Critical chance', better: 'high', show: p1 }, { key: 'critMult', label: 'Critical multiplier', better: 'high', show: x => (Math.round(x * 10) / 10) + '\u00d7' }, { key: 'status', label: 'Status chance', better: 'high', show: p1 }
  ].concat(targets.map((t, i) => ({ key: 'ttk' + i, label: 'Time to kill a level ' + C.level + (C.steelPath ? ' Steel Path ' : ' ') + t.name, better: 'low', show: time })));
  const rows = PantheonOmoikane.compare(C.cols, metrics);
  const table = el('table', { class: 'data cov-table' }, el('tr', {}, el('th', {}, ''), ...C.cols.map((c, i) => el('th', {},
    typeof itemPicture === 'function' ? itemPicture(c.entry.weapon.uniqueName, 's', '') : null, ' ' + c.label, ' ',
    el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Take ' + c.label + ' out of the comparison', onclick: () => { C.picks.splice(i, 1); redraw(); } }, '\u2715')))));
  rows.forEach((r, n) => table.append(el('tr', {}, el('th', { scope: 'row' }, r.label), ...r.values.map((v, i) => el('td', { class: r.best.includes(i) ? 'cov-best' : '' }, v == null ? '\u2014' : metrics[n].show(v) + (r.best.includes(i) ? ' \u2713' : ''))))));
  table.append(el('tr', {}, el('th', { scope: 'row' }, ''), ...C.cols.map(c => el('td', {}, typeof thothOpen === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Open ' + c.label + ' in Hephaestus', onclick: () => thothOpen(idx, { entry: c.entry }) }, 'Open') : null))));
  kids.push(el('div', { class: 'table-wrap' }, table),
    el('p', { class: 'dim' }, 'A tick marks the best of a row; no tick means the builds are level there. Times are direct hits on one enemy (status effects over time are in Athena). Builds of different weapons can be compared; for one weapon\'s builds the rows show what each trade costs.'));
  return wrap();
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'omoikane-compare', page: 'omoikane', label: 'Omoikane: the builds picked to compare',
  picked: () => omoikaneCompare.picks.length > 0,
  clear: () => { omoikaneCompare.picks = []; omoikaneCompare.key = ''; omoikaneCompare.cols = null; omoikaneRedraw(); },
  pick: async () => { show('omoikane'); await new Promise(r => setTimeout(r, 300)); if (typeof clearSweepTab === 'function') clearSweepTab(/^Compare builds/i); const idx = buildForgeIndex(), list = omoikaneBuildList(idx); omoikaneCompare.picks = list.slice(0, 2).map(e => e.key); omoikaneCompare.key = ''; omoikaneRedraw(); }
});

// ---- Compare Warframe builds (s52): two to four saved Warframe builds in columns ----
// The numbers are the Warframe planner's own measures of each build (PantheonFramePlanner.measure): the Warframe's
// stats, its four ability stats, how much damage it can take, and how much of what its abilities use the energy it
// makes on its own covers (uptime.js's ratio: not a share of time).
const omoikaneFrameCompare = { picks: [], key: '', cols: null };
// A saved Warframe build as the planner's engine takes it (as frameForgeEngineBuild does for the bench).
function omoikaneFrameEngineBuild(idx, b) {
  const eb = PantheonFramePlanner.emptyBuild();
  const slot = (s, byId) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: Number(s.rank) || 0 } : null; };
  const eight = a => { const out = (Array.isArray(a) ? a : []).slice(0, 8); while (out.length < 8) out.push(null); return out; };
  eb.mods = eight(b.mods).map(s => slot(s, idx.modById));
  eb.aura = slot(b.aura, idx.auraById); eb.aura2 = slot(b.aurab, idx.auraById); eb.exilus = slot(b.exilus, idx.modById);
  eb.arcanes = [0, 1].map(i => slot((b.arcanes || [])[i], idx.arcaneById));
  eb.shards = (b.shards || []).filter(s => s && s.colour).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
  eb.helminth = b.helminth && b.helminth.ability ? { ability: b.helminth.ability, slot: Number(b.helminth.slot) || 1 } : null;
  eb.invigorations = { offense: (b.invigorations && b.invigorations.offense) || null, utility: (b.invigorations && b.invigorations.utility) || null };
  return eb;
}
function omoikaneFrameMeasure(idx, f, b) {
  const values = {};
  try {
    const m = PantheonFramePlanner.measure(framePlannerCtx(f), omoikaneFrameEngineBuild(idx, b)), fs = m.detail.frameStats.stats, ab = m.detail.abilityStats.stats;
    Object.assign(values, { health: fs.health, shield: fs.shield, armor: fs.armor, energy: fs.energy, strength: ab.strength, duration: ab.duration, range: ab.range, efficiency: ab.efficiency,
      survival: m.measures.survival ? m.measures.survival.value : null, uptime: m.measures.uptime ? m.measures.uptime.ratio : null });
  } catch (e) { /* a build the maths cannot work out shows no numbers */ }
  return { label: (b.name || 'Build') + ' · ' + f.name, frame: f, build: b, values };
}
function omoikaneFrameCompareSection() {
  const kids = [el('h2', {}, 'Compare Warframe builds')];
  const wrap = () => el('section', { class: 'section' }, ...kids);
  if (typeof PantheonFramePlanner === 'undefined' || typeof framePlannerCtx !== 'function' || typeof framePlannerFrames !== 'function' || typeof PantheonOmoikane === 'undefined' || !wiki || !wiki.abilities) { kids.push(el('p', { class: 'dim' }, 'The Warframe measures are not loaded.')); return wrap(); }
  if (typeof frameBuilds !== 'undefined' && frameBuilds === null && typeof loadFrameBuilds === 'function') { loadFrameBuilds().then(omoikaneRedraw); kids.push(el('p', { class: 'dim' }, 'Reading your saved Warframe builds…')); return wrap(); }
  const idx = buildForgeIndex(), frames = framePlannerFrames(), C = omoikaneFrameCompare;
  const list = (Array.isArray(frameBuilds) ? frameBuilds : []).map(b => ({ key: b.id, build: b, frame: frames.find(f => f.id === b.frame) })).filter(e => e.frame)
    .map(e => Object.assign(e, { label: (e.build.name || 'Build') + ' · ' + e.frame.name })).sort((a, b) => a.label.localeCompare(b.label));
  kids.push(el('p', { class: 'dim' }, 'Put two to four of your saved Warframe builds side by side. The best number of each row is marked.'));
  if (list.length < 2 && readFailed('frameBuilds')) { kids.push(el('p', { role: 'status' }, 'Your saved Warframe builds ' + READ_FAILED_WORDS)); return wrap(); }
  if (list.length < 2) { kids.push(el('p', { role: 'status' }, 'You need at least two saved Warframe builds to compare. Save builds on Hephaestus\'s Warframe tab.')); return wrap(); }
  C.picks = C.picks.filter(k => list.some(e => e.key === k)).slice(0, OMOIKANE_COMPARE_MAX);
  const redraw = () => { C.key = ''; omoikaneRedraw(); };
  const add = el('select', { class: 'field', 'aria-label': 'Add a Warframe build to compare' }, el('option', { value: '' }, C.picks.length >= OMOIKANE_COMPARE_MAX ? 'Four builds is the most' : 'Add a Warframe build…'),
    ...list.filter(e => !C.picks.includes(e.key)).map(e => el('option', { value: e.key }, e.label)));
  if (C.picks.length >= OMOIKANE_COMPARE_MAX) add.disabled = true;
  add.addEventListener('change', () => { if (add.value) { C.picks.push(add.value); redraw(); } });
  kids.push(el('p', {}, add, ' ', typeof clearSelection === 'function' ? clearSelection('omoikane-frame-compare') : null));
  if (C.picks.length < 2) { kids.push(el('p', { role: 'status' }, C.picks.length ? 'Add one more build to compare with ' + list.find(e => e.key === C.picks[0]).label + '.' : 'Pick two builds to start.')); return wrap(); }
  const key = [catalogueBuild, C.picks.join(','), JSON.stringify(C.picks.map(k => list.find(e => e.key === k).build.savedAt || 0))].join('|');
  if (C.key !== key) { C.key = key; C.cols = C.picks.map(k => { const e = list.find(x => x.key === k); return omoikaneFrameMeasure(idx, e.frame, e.build); }); }
  const n0 = x => Math.round(x).toLocaleString(PantheonFormat.locale()), p0 = x => Math.round(x * 100).toLocaleString(PantheonFormat.locale()) + '%';
  const metrics = [
    { key: 'health', label: 'Health', better: 'high', show: n0 }, { key: 'shield', label: 'Shields', better: 'high', show: n0 }, { key: 'armor', label: 'Armour', better: 'high', show: n0 }, { key: 'energy', label: 'Energy', better: 'high', show: n0 },
    { key: 'strength', label: 'Ability Strength', better: 'high', show: p0 }, { key: 'duration', label: 'Ability Duration', better: 'high', show: p0 }, { key: 'range', label: 'Ability Range', better: 'high', show: p0 }, { key: 'efficiency', label: 'Ability Efficiency', better: 'high', show: p0 },
    { key: 'survival', label: 'Damage it can take in a minute under fire', better: 'high', show: n0 }, { key: 'uptime', label: 'Energy it makes on its own, against what its abilities use', better: 'high', show: x => p0(Math.min(1, x)) }];
  const rows = PantheonOmoikane.compare(C.cols, metrics);
  const table = el('table', { class: 'data cov-table' }, el('tr', {}, el('th', {}, ''), ...C.cols.map((c, i) => el('th', {},
    typeof itemPicture === 'function' ? itemPicture(c.frame.id, 's', '') : null, ' ' + c.label, ' ',
    el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Take ' + c.label + ' out of the comparison', onclick: () => { C.picks.splice(i, 1); redraw(); } }, '✕')))));
  rows.forEach((r, n) => table.append(el('tr', {}, el('th', { scope: 'row' }, r.label), ...r.values.map((v, i) => el('td', { class: r.best.includes(i) ? 'cov-best' : '' }, v == null ? '—' : metrics[n].show(v) + (r.best.includes(i) ? ' ✓' : ''))))));
  kids.push(el('div', { class: 'table-wrap' }, table),
    el('p', { class: 'dim' }, 'A tick marks the best of a row; no tick means the builds are level there. The last two rows are the Warframe planner\'s measures, with its settings (squad, play style) as they are set on the Warframe planner tab. Builds of different Warframes can be compared, but the last two rows then say more about the Warframes than the builds. Exalted weapons are not compared here.'));
  return wrap();
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'omoikane-frame-compare', page: 'omoikane', label: 'Omoikane: the Warframe builds picked to compare',
  picked: () => omoikaneFrameCompare.picks.length > 0,
  clear: () => { omoikaneFrameCompare.picks = []; omoikaneFrameCompare.key = ''; omoikaneFrameCompare.cols = null; omoikaneRedraw(); },
  pick: async () => { show('omoikane'); await new Promise(r => setTimeout(r, 300)); if (typeof clearSweepTab === 'function') clearSweepTab(/^Compare builds/i); if (typeof loadFrameBuilds === 'function') await loadFrameBuilds(); omoikaneFrameCompare.picks = (frameBuilds || []).slice(0, 2).map(b => b.id); omoikaneFrameCompare.key = ''; omoikaneRedraw(); }
});

// The page's sub-tabs. mine: the sections made for the goals, "Do next" first, then the goals compared and their order.
function omoikaneTabs(mine) {
  const tabs = [{ id: 'next', label: 'Do next', draw: () => mine[0] }];
  if (mine.length > 1) tabs.push({ id: 'goals', label: 'Goals', draw: () => mine.slice(1) });
  if (typeof plannerSection === 'function') tabs.push({ id: 'weapon', label: 'Weapon planner', draw: () => plannerSection() });
  if (typeof framePlannerSection === 'function') tabs.push({ id: 'frame', label: 'Warframe planner', draw: () => framePlannerSection() });
  tabs.push({ id: 'ladder', label: 'Rank up next', draw: () => omoikaneLadderSection() }, { id: 'synergy', label: 'Synergies', draw: () => omoikaneInterplaySection() });
  tabs.push({ id: 'compare', label: 'Compare builds', draw: () => [omoikaneCompareSection(), omoikaneFrameCompareSection()] });
  return subTabs('omoikane', tabs);
}

// "Do next" without a goal: what the account itself offers. What is owned and still levels (Lugh's own count), the
// systems not used yet (Lugh's Breadth) and the way to a first goal, each one press from its page.
function omoikaneWithoutGoals() {
  const go = (page, tab) => () => { if (tab) PantheonBlocks.rememberTab(page, tab); show(page); };
  const card = (title, big, words, items, label, open) => el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, title),
    big == null ? null : el('div', { class: 'hero-num' }, el('b', {}, String(big[0])), el('span', {}, big[1])),
    el('div', { class: 'hero-sub' }, words), items && items.length ? el('ul', { class: 'goal-hits' }, ...items) : null,
    el('p', {}, el('button', { class: 'btn btn-secondary', type: 'button', onclick: open }, label)));
  const cards = [];
  if (account && catalogue) {
    let m = null, b = null;
    try { m = PantheonProgress.mastery(catalogue, account); } catch (e) { m = null; }
    const levelling = m ? m.kinds.flatMap(k => k.levelling) : [];
    if (levelling.length) cards.push(card('Level what you own', [levelling.length, PantheonFormat.word(levelling.length, 'thing still levels', 'things still level')], 'The quickest mastery: you have them already.',
      levelling.slice(0, 5).map(x => el('li', {}, typeof itemPicture === 'function' ? itemPicture(x.id, 's', '') : null, ' ', x.name)), 'Open Mastery', go('lugh', 'mastery')));
    try { b = typeof PantheonBreadth !== 'undefined' ? PantheonBreadth.view(account, lughBreadthJudged()) : null; } catch (e) { b = null; }
    if (b && b.firsts.length) cards.push(card('Use more of the game', [b.firsts.length, PantheonFormat.word(b.firsts.length, 'system to look at', 'systems to look at')], 'They change builds, and you have not used them or only started.',
      b.firsts.slice(0, 5).map(s => el('li', {}, s.name)), 'Open Breadth', go('lugh', 'breadth')));
  }
  cards.push(card('Set a goal', null, 'Pick anything in the game, and this tab says what to do for it next: what to build, buy or farm, in order.', null, 'Open Goals', go('ganesha')));
  return el('section', { class: 'section' }, el('h2', {}, 'Do next'), el('div', { class: 'hero no-names' }, ...cards));
}

function renderOmoikane() {
  const parts = [el('h1', {}, 'Omoikane'), el('p', { class: 'lead' }, 'Advice: what to do next for your goals, builds that fit what you want, which mod to rank up next, and which mods help or hurt each other.')];
  const how = [];   // "How we worked it out" at the end of the page (plain pages, s38)
  if (!gameFiles || !gameFiles.ExportRecipes || !catalogue) {
    parts.push(gameDataWaiting());
    return parts;
  }
  if (typeof ganeshaGoals === 'undefined' || ganeshaGoals === null) { loadGaneshaGoals().then(omoikaneRedraw); parts.push(el('p', { class: 'dim' }, 'Reading your goals…')); return parts; }
  // The same sources Ganesha, Kairos and Seshat read; each is asked for once and the page redraws when it arrives.
  if (ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); ganeshaIndexFor = catalogueBuild; }
  if (ganeshaVendors === null) loadGaneshaVendors().then(omoikaneRedraw);
  ganeshaWantPrices(omoikaneRedraw);
  if (ganeshaResearch === null) loadGaneshaResearch().then(omoikaneRedraw);
  if (typeof kairosWorld !== 'undefined' && kairosWorld === null) loadKairosWorld().then(omoikaneRedraw);
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (meta && typeof loadSeshatHistory === 'function' && seshatHistoryFor !== meta.key + '|' + meta.importedAt) loadSeshatHistory(meta).then(omoikaneRedraw);

  const now = Date.now(), index = ganeshaIndex;
  const active = ganeshaGoals.filter(g => !g.done), finished = ganeshaGoals.filter(g => g.done);
  if (!account) parts.push(noAccountLine('No account loaded, so Pantheon counts everything as missing.'));
  if (omoikaneMessage) parts.push(plainStatus(omoikaneMessage));
  // Plan 22 step 4: the page is sub-tabs (Do next, Goals, the two planners, Rank up next, Synergies). The sections
  // pushed from here on are taken off again by omoikaneTabs and shown by their tab; only the open tab is built.
  const first = parts.length;
  if (!active.length) {
    parts.push(omoikaneWithoutGoals());
    parts.push(omoikaneTabs(parts.splice(first)));
    return parts;
  }

  const gathered = id => { const row = catalogueById && catalogueById.get(id); return !!(row && row.category === 'Resource' && dropIndex && PantheonDrops.sourcesFor(dropIndex, row.name).length); };
  const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
  const world = typeof kairosWorld !== 'undefined' && kairosWorld ? kairosWorld.world : null;
  const found = world && typeof kairosFound === 'function' ? kairosFound(world, now) : [];
  let pace = null;
  if (typeof seshatHistory !== 'undefined' && Array.isArray(seshatHistory)) {
    const week = PantheonSeshat.flows(seshatHistory, now, [{ id: 'week', name: '', ms: 7 * 86400000 }]).spans[0];
    pace = week.lines.find(l => l.id === 'credits').perDay;
  }
  // ("Read the wiki lines too") Gear the Market sells built is a purchase in credits; Ganesha reads the wiki's lines.
  if (typeof ganeshaAcqFile !== 'undefined' && ganeshaAcqFile === null && typeof loadGaneshaAcquisition === 'function') loadGaneshaAcquisition().then(omoikaneRedraw);
  const c = PantheonOmoikane.counsel(active, index, account, { gathered, masteryOf, name: ganeshaName, offers: ganeshaOffers, found, creditsPerDay: pace,
    noWay: typeof ganeshaNoWay === 'function' ? ganeshaNoWay : undefined,   // ("Offer marked, fill later") goals with no known recipe or shop
    bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined, comesWith: typeof ganeshaComesWith === 'function' ? ganeshaComesWith : undefined,
    blueprintPrice: typeof ganeshaBlueprintPrice === 'function' ? ganeshaBlueprintPrice : undefined });

  // ---------- Do next ----------
  const open = page => el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => show(page) }, 'Open ' + OMOIKANE_PAGE_NAME[page]);
  const shown = c.advice.slice(0, 14);
  // (Redesign, s57) Each step as a numbered card: what to do large, why under it, the page that does it.
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Do next'),
    c.advice.length ? el('ol', { class: 'om-steps' }, ...shown.map((a, i) => el('li', { class: 'om-step' + (i === 0 ? ' om-first' : '') },
      el('span', { class: 'om-num' }, String(i + 1)),
      el('div', { class: 'om-body' }, el('div', { class: 'om-title' }, a.title), el('div', { class: 'dim' }, a.why)),
      open(OMOIKANE_PAGE[a.kind] || 'ganesha'))))
      : el('p', { class: 'dim' }, 'Nothing stands out. Every goal is waiting on things to gather; Ganesha says where each comes from.'),
    c.advice.length > shown.length ? el('p', { class: 'dim' }, 'And ' + (c.advice.length - shown.length) + ' more of the same kinds.') : null));
  how.push(el('p', { class: 'dim' }, 'Do next is in this order: what you already have, what can be built now, what the list\'s order holds back, parts that can be started, things you can buy with what you hold, what\'s live in the game right now, then what only needs credits, the closest of the rest, and what a Mastery Rank blocks.'));

  // ---------- The goals compared ----------
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Chase'), el('th', {}, 'Goal'), el('th', {}, 'Where it stands'), el('th', {}, 'Still to get'), el('th', {}, 'Credits'), el('th', {}, 'Build time'), el('th', {}, 'Place in your list')));
  const place = new Map(active.map((g, i) => [g.id, i + 1]));
  for (const r of c.rows.slice().sort((a, b) => a.rank - b.rank)) {
    t.append(el('tr', {}, el('td', {}, String(r.rank)), el('td', {}, ganeshaName(r.goal.item) + (r.goal.count > 1 ? ' ×' + r.goal.count : '')), el('td', {}, r.stageText),
      // (BH3-033) A goal with no known way shows "—", not "nothing" and 0 credits (ganeshaCounselFigures).
      el('td', {}, ganeshaCounselFigures(r).still),
      el('td', {}, ganeshaCounselFigures(r).credits), el('td', {}, r.seconds ? PantheonGoals.duration(r.seconds) : '—'), el('td', { class: 'dim' }, String(place.get(r.goal.id)))));
  }
  // (Redesign, s57) A card per goal in chase order: its place, picture and name, where it stands as a pill, and what
  // is still to get, the credits and the build time as figures. The table stays under a box.
  const goalCards = el('div', { class: 'cov-cards' }, ...c.rows.slice().sort((a, b) => a.rank - b.rank).map(r => el('section', { class: 'figure cov-card' + (ganeshaCounselFigures(r).full ? ' lugh-full' : '') },
    el('div', { class: 'cov-build' }, el('span', { class: 'om-num om-num-s' }, String(r.rank)), typeof itemPicture === 'function' ? itemPicture(r.goal.item, 's', '') : null,
      el('span', {}, ganeshaName(r.goal.item) + (r.goal.count > 1 ? ' ×' + r.goal.count : ''))),
    el('div', { class: 'world-chips' }, el('span', { class: 'world-task' + (ganeshaCounselFigures(r).full ? ' lugh-started' : '') }, r.stageText), el('span', { class: 'world-task dim' }, 'your #' + place.get(r.goal.id))),
    el('div', { class: 'om-figs' },
      el('div', {}, el('b', {}, ganeshaCounselFigures(r).count), el('span', { class: 'dim' }, ganeshaCounselFigures(r).word)),
      el('div', {}, el('b', { class: r.creditsShort ? 'bad' : '' }, r.stage === 'unknown' ? '—' : ganeshaNumber(r.credits)), el('span', { class: 'dim' }, ' credits' + (r.creditsShort ? ', ' + ganeshaNumber(r.creditsShort) + ' short' : ''))),
      r.seconds ? el('div', {}, el('b', {}, PantheonGoals.duration(r.seconds)), el('span', { class: 'dim' }, ' to build')) : null))));
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Your goals compared'), goalCards, plainDetails('omoikane.goalTable', 'As a table', el('div', { class: 'table-wrap' }, t)),
    el('p', { class: 'dim' }, '"Chase" puts the goal nearest to done first. Your own order in Ganesha still decides.')));
  how.push(el('p', { class: 'dim' }, '"Chase" ranks by where a goal stands, then the fewest different things still to get, then the shortest build. It does not know what you want most.'));

  // ---------- Another order ----------
  const useOrder = async () => {
    try { ganeshaGoals = (await postJson('/api/goals/order', { ids: c.order.ids.concat(finished.map(g => g.id)) })).goals || ganeshaGoals; omoikaneMessage = 'The goals are now in the suggested order.'; }
    catch (e) { omoikaneMessage = plainProblem('Couldn\'t change the order.', e); }
    omoikaneRedraw();
  };
  // (Redesign, s57) The two orders as two figures: goals buildable now in yours, and in the suggested one.
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'The order of your goals'),
    el('div', { class: 'figures' },
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Buildable now, your order'), el('div', { class: 'figure-value' }, String(c.order.readyNow))),
      c.order.changed ? el('div', { class: 'figure om-better' }, el('div', { class: 'figure-name' }, 'Buildable now, suggested order'), el('div', { class: 'figure-value' }, String(c.order.readyThen))) : null),
    c.order.changed
      ? el('p', {}, 'In the order above, ' + c.order.readyThen + PantheonFormat.word(c.order.readyThen, ' goal', ' goals') + ' could be built now, against ' + c.order.readyNow + ' in your order: goals higher in your list are holding things that nearer goals need. ',
          el('button', { class: 'btn', type: 'button', onclick: useOrder }, 'Use this order'))
      : el('p', { class: 'dim' }, 'No other order would let you build more now' + (c.order.readyNow ? ' than the ' + c.order.readyNow + ' you can already build.' : '.')),
    el('p', { class: 'dim' }, 'The top goal gets your resources first. Changing the order here is the same as Up and Down in Ganesha.')));

  parts.push(omoikaneTabs(parts.splice(first)));

  how.push(el('p', { class: 'dim' }, 'What Omoikane weighs: the game\'s recipes, what you own, your credits and standing, the shops, what\'s live in the game now, and your credits\' pace over the last 7 days. The upgrade ladder uses Hephaestus\'s damage maths. Not yet: how long gathering takes, what a goal is worth to you, and comparing whole plans.'));
  parts.push(plainDetails('omoikane.how', 'How we worked it out', ...how));
  return parts;
}
