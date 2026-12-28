// Omoikane's build profiles planner (docs/planning/20-build-profiles.md, step 1: one weapon). The player sets a profile
// (six spokes, sliders 0-10 with optional floors; presets per mission objective), the target and the toggles, may hold
// things fixed (a weapon, mods, an arcane), and Pantheon suggests weapon builds that fit it, each scored twice: against
// the best found in the game and the best found on the account. Uses main.js (el, account, wiki, loadWiki, postJson,
// catalogueBuild), hephaestus.js (buildForgeIndex, WEAPON_PRODUCTS), ledger-ui.js (ledgerTools), ganesha.js
// (ganeshaNewId, ganeshaNumber) and the engines PantheonPlanner, PantheonWeapon, PantheonCapacity, PantheonOmoikane,
// PantheonGoals. Profiles, presets and scoring setups the player saves are kept in this browser (localStorage).
'use strict';

const PLANNER_TARGETS = [
  { name: 'Heavy Gunner', label: 'Grineer (Heavy Gunner)' },
  { name: 'Corpus Tech', label: 'Corpus (Corpus Tech)' },
  { name: 'Ancient Disruptor', label: 'Infested (Ancient Disruptor)' },
  { name: 'Corrupted Heavy Gunner', label: 'Corrupted (Corrupted Heavy Gunner)' },
  { name: 'Battalyst', label: 'Sentient (Battalyst)' },
  // The three newer factions (s48), a heavy unit of each from the wiki's enemy table; a table without one leaves it out.
  { name: 'The Hollow Vein', label: 'The Murmur (The Hollow Vein)' },
  { name: 'Scaldra Dedicant', label: 'Scaldra (Scaldra Dedicant)' },
  { name: 'Techrot Scaart', label: 'Techrot (Techrot Scaart)' }
];
const PLANNER_SLOTS = { LongGuns: 'Primary', Pistols: 'Secondary', Melee: 'Melee' };
// How many of the top suggestions are re-scored with each guess moved (E1, s36): a few, to keep it cheap.
const PLANNER_SENS_TOP = 4;
const plannerStore = {
  get(key, fallback) { try { const v = localStorage.getItem('pantheon.planner.' + key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
  set(key, value) { try { localStorage.setItem('pantheon.planner.' + key, JSON.stringify(value)); } catch (e) { /* private window: kept for this visit only */ } }
};
// A keyed cache in this browser that holds only its newest few entries (s48 audit: the planners' bests were kept
// under every key ever used, each key a long text, with nothing ever dropped).
function plannerCacheGet(name, key) { const all = plannerStore.get(name, {}); return all && Object.prototype.hasOwnProperty.call(all, key) ? all[key] : null; }
function plannerCacheSet(name, key, value, keep) {
  const all = plannerStore.get(name, {}) || {};
  delete all[key];
  all[key] = value;
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - (keep || 8)))) delete all[k];
  plannerStore.set(name, all);
}
const planner = {
  slot: 'LongGuns', weaponId: '', anchorMods: [], anchorArcane: '',
  profile: plannerStore.get('profile', null), scoring: plannerStore.get('scoring', null),
  target: 'Heavy Gunner', level: 200, steelPath: true, owned: false, forma: true, rankBy: 'game', mrOnly: true,
  running: null, results: null, message: '', bests: {}, why: {}, showScoring: false,
  // Plan 23 (s48): the Warframe's Ability Strength an exalted weapon is worked out at, in percent.
  exStrength: Math.max(10, Math.min(1000, Number(plannerStore.get('exStrength', 100)) || 100)),
  exRank: null,   // the ability's rank an exalted weapon is worked out at (null: its top rank)
  exAttack: 0,    // which of an exalted gun's attacks is built for (the wiki's order; 0: the first)
  // (2026-12-22) A weapon that ramps while firing (Peacemaker's Regulators): 'full' (sustained fire) or 'first' (the
  // first burst). PantheonAbilities.exaltedWeapon's ramp option.
  exRamp: plannerStore.get('exRamp', 'full') === 'first' ? 'first' : 'full'
};
if (!planner.profile && typeof PantheonPlanner !== 'undefined') planner.profile = PantheonPlanner.profileFrom('steelPath');
if (!planner.scoring && typeof PantheonPlanner !== 'undefined') planner.scoring = PantheonPlanner.baseline();
// A scoring saved before a setting existed takes the baseline's value for it.
if (planner.scoring && typeof PantheonPlanner !== 'undefined') {
  const base = PantheonPlanner.baseline();
  for (const k of Object.keys(base)) if (planner.scoring[k] == null) planner.scoring[k] = base[k];
  // Saved before melee styles (s34): the combo then was a fixed x1 nobody set; the baseline's x4 replaces it.
  if (planner.scoring.fight && planner.scoring.fight.meleeAttack == null) planner.scoring.fight.comboMultiplier = base.fight.comboMultiplier;
  planner.scoring.fight = Object.assign({}, base.fight, planner.scoring.fight);
}
// A profile saved before crowds existed takes its preset's crowd.
if (planner.profile && typeof PantheonPlanner !== 'undefined' && !planner.profile.crowd) planner.profile.crowd = PantheonPlanner.crowdOf(planner.profile);

function plannerRedraw() { if (typeof omoikaneRedraw === 'function') omoikaneRedraw(); }

// The radar: the profile (sliders) as a dashed outline, the game score filled, the account score as an outline.
function plannerRadar(sliders, game, accountScores, size) {
  const P = PantheonPlanner, S = P.SPOKES, R = (size || 220) / 2 - 22, cx = (size || 220) / 2, cy = (size || 220) / 2;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  // The frame is wider than the chart so the spoke names fit beside it.
  const pad = 46, wide = (size || 220) + 2 * pad;
  svg.setAttribute('viewBox', (-pad) + ' 0 ' + wide + ' ' + (size || 220));
  svg.setAttribute('width', String(wide)); svg.setAttribute('height', String(size || 220));
  svg.setAttribute('role', 'img');
  const at = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / S.length, r = R * Math.max(0, Math.min(10, v || 0)) / 10; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const add = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); svg.append(n); return n; };
  for (const ring of [2.5, 5, 7.5, 10]) add('polygon', { points: S.map((s, i) => at(i, ring).join(',')).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.15' });
  S.forEach((s, i) => {
    const [x, y] = at(i, 10);
    add('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: 'currentColor', 'stroke-opacity': '0.2' });
    const [lx, ly] = at(i, 11.4);
    const t = add('text', { x: lx, y: ly, 'text-anchor': Math.abs(lx - cx) < 4 ? 'middle' : lx < cx ? 'end' : 'start', 'dominant-baseline': 'middle', 'font-size': '10', fill: 'currentColor' });
    t.textContent = PLANNER_PLAIN_SPOKE[s] + (game && game[s] == null ? ' —' : '');
  });
  const poly = (vals, attrs) => add('polygon', Object.assign({ points: S.map((s, i) => at(i, vals[s] == null ? 0 : vals[s]).join(',')).join(' ') }, attrs));
  if (game) poly(game, { fill: '#3aa36b', 'fill-opacity': '0.35', stroke: '#3aa36b', 'stroke-width': '1.5' });
  if (accountScores) poly(accountScores, { fill: 'none', stroke: '#d08a2c', 'stroke-width': '1.5' });
  if (sliders) poly(sliders, { fill: 'none', stroke: 'currentColor', 'stroke-dasharray': '4 3', 'stroke-width': '1' });
  const title = document.createElementNS(ns, 'title');
  title.textContent = 'Dashed: your profile. Filled: score against the best in the game. Orange outline: against the best on your account.';
  svg.prepend(title);
  return svg;
}

// The account's mastery rank, or null with no account.
function plannerMr() { return account && account.summary && account.summary.mr != null ? Number(account.summary.mr) : null; }
function plannerOwnedWeapon(w) { return w && account && Array.isArray(account.arsenal) ? forgeOwnedFor(w) || null : null; }
// Whether the planner may suggest a weapon (beyond being a Warframe's: PantheonPlanner.forWarframes): with "within my
// mastery rank", one the account may use (its mastery rank reaches the weapon's, or it owns it).
function plannerMayUse(w) { return PantheonPlanner.masteryAllows(w, planner.mrOnly ? plannerMr() : null, plannerOwnedWeapon(w)); }
// Plan 23 (s48): the exalted weapons of the chosen slot, each as a weapon the engine can mod
// (PantheonAbilities.exaltedWeapon: the wiki's damage at the ability's top rank, times the Ability Strength set here).
// Only those in DE's game data. They can be built around; Pantheon does not pick one by itself (each needs its
// Warframe), and they are scored against the best normal weapons of the slot.
// One exalted item ({ name, id, slot }) as an engine weapon with its sources, or null. o: exaltedWeapon's options.
function plannerExaltedMake(item, o) {
  const A = typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null;
  if (!A || !A.exaltedWeapon || !wiki || !wiki.abilities || typeof forgeList !== 'function') return null;
  const r = A.exaltedWeapon(wiki.abilities, forgeList('ExportWeapons'), item, Object.assign({ ramp: planner.exRamp }, o || {}));
  return r && r.weapon.totalDamage > 0 ? Object.assign(r.weapon, { exaltedSources: r.sources }) : null;
}
let plannerExaltedCache = { key: '', list: [] };
function plannerExaltedList() {
  const A = typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null;
  if (!A || !A.exaltedWeapon || !wiki || !wiki.abilities || typeof forgeList !== 'function') return [];
  const key = catalogueBuild + '|' + planner.slot + '|' + planner.exStrength + '|' + planner.exRank + '|' + planner.weaponId + '|' + planner.exAttack + '|' + planner.exRamp;
  if (plannerExaltedCache.key !== key) {
    const exported = forgeList('ExportWeapons'), ids = new Set(exported.map(w => w.uniqueName));
    const list = A.exaltedList(wiki.abilities).filter(x => PLANNER_SLOTS[planner.slot] === x.slot && ids.has(x.id)).map(x => {
      // (The chosen attack is the held weapon's only: a gun's charged shot or alternate fire.)
      const r = A.exaltedWeapon(wiki.abilities, exported, x, { strength: planner.exStrength / 100, rank: planner.exRank, attack: x.id === planner.weaponId && x.slot !== 'Melee' ? planner.exAttack : 0, ramp: planner.exRamp });
      return r && r.weapon.totalDamage > 0 ? Object.assign(r.weapon, { exaltedSources: r.sources }) : null;
    }).filter(Boolean);
    // Exalted items the wiki's table does not list (Garuda's Talons, a passive: no ability scales them): DE's entry as it is.
    const known = new Set(Object.values(wiki.abilities.weapons || {}).map(w => w && w.id));
    if (planner.slot === 'Melee') for (const e of exported) {
      if (!e || e.productCategory !== 'SpecialItems' || known.has(e.uniqueName) || !/^\/Lotus\/Powersuits\//.test(e.uniqueName || '') || !(e.totalDamage > 0) || !Array.isArray(e.damagePerShot)) continue;
      const r = A.exaltedWeapon(wiki.abilities, exported, { name: e.name, id: e.uniqueName, slot: 'Melee' }, {});
      if (r) { r.weapon.exalted.frame = e.name.replace(/ (Prime )?Talons$/, (m, p) => (p ? ' Prime' : '')); list.push(Object.assign(r.weapon, { exaltedSources: r.sources })); }
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    plannerExaltedCache = { key, list };
  }
  return plannerExaltedCache.list;
}
// A weapon of the planner by its game id: a normal one, or an exalted one of the chosen slot.
function plannerWeaponById(idx, id) { return (id && (idx.byId.get(id) || plannerExaltedList().find(w => w.uniqueName === id))) || null; }
// An exalted weapon's suggestion put on its Warframe in Hephaestus's Warframe tab (its own config there).
function plannerToFrameTab(r) {
  const fr = typeof framePlannerFrames === 'function' && r.weapon.exalted ? framePlannerFrames().find(f => f.name === r.weapon.exalted.frame) : null;
  if (!fr || typeof frameForgePick !== 'function' || typeof frameForgeExtra !== 'function') return false;
  if (frameForge.frameId !== fr.id) frameForgePick(fr.id);
  plannerFillExtra(r.weapon, r.build);
  frameForge.openPage = frameItemPage(r.weapon.uniqueName);
  PantheonBlocks.rememberTab('hephaestus', 'frame');
  show('hephaestus');
  return true;
}
// A planner build of an exalted weapon written into its config on Hephaestus's Warframe tab (the Warframe open there).
function plannerFillExtra(weapon, build) {
  const r = { weapon, build };
  const st = frameForgeExtra(r.weapon.uniqueName), ref = s => (s && s.mod && s.mod.uniqueName ? { id: s.mod.uniqueName, rank: s.rank } : null);
  st.mods = Array.from({ length: 8 }, (_, i) => ref((r.build.mods || [])[i]));
  st.exilus = ref(r.build.exilus); st.arcane = ref(r.build.arcane);
  // Each slot takes the polarity the planner fitted it to (its Forma included), so the capacity there is the planner's.
  const g = plannerRoom(r.weapon).grid(r.build);
  st.polarities = { mods: Array.from({ length: 8 }, (_, i) => (g.mods[i] && g.mods[i].polarity) || ''), aura: '', exilus: (g.exilus && g.exilus.polarity) || '', stance: (st.polarities && st.polarities.stance) || '' };
  st.from = 'planner'; st.config = null; st.open = null;
}
// The Ability Strength of the Warframe build open in Hephaestus's Warframe tab, when it is this Warframe (or its Prime
// or Umbra): { percent, frame } or null.
function plannerForgeStrength(frameName) {
  try {
    if (typeof frameForgeFrame !== 'function' || typeof frameForgeEngineBuild !== 'function' || typeof framePlannerCtx !== 'function') return null;
    const fr = frameForgeFrame(), base = n => PantheonCodex.frameBaseOf(n);
    if (!fr || !frameName || base(fr.name) !== base(frameName)) return null;
    const m = PantheonFramePlanner.measure(framePlannerCtx(fr), frameForgeEngineBuild(buildForgeIndex()));
    const s = Number(m.detail.abilityStats.stats.strength);
    return s > 0 ? { percent: Math.round(s * 100), frame: fr.name } : null;
  } catch (e) { return null; }
}
// What an exalted weapon's build costs in energy, as a sentence for its card ('' when it is not worked out). Channelled
// ones drain every second (the uptime engine's table, at 100% Efficiency and Duration); Whipclaw, Landslide and
// Shattered Lash cost their ability's energy on every cast; Artemis Bow 15 a shot.
const PLANNER_CAST_EACH = { Whipclaw: true, Landslide: true, 'Shattered Lash': true };
function plannerExaltedEnergy(r) {
  const x = r.weapon.exalted, U = typeof PantheonUptime !== 'undefined' ? PantheonUptime : null;
  if (!x || x.plain || !x.ability || !U || !wiki.abilities || !wiki.abilities.abilities[x.ability]) return '';
  const dps = r.measures && r.measures.weaponPower ? r.measures.weaponPower.value : 0;
  const n = v => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale());
  const ab = Object.assign({ name: x.ability }, wiki.abilities.abilities[x.ability]), drain = U.CHANNEL_DRAIN[x.ability];
  let rate = 0;
  try { const ev = plannerEvaluator(r.weapon, null, r.ownedOnly)(r.build); rate = ev && ev.result ? (Number(ev.result.fireRate) || 0) : 0; } catch (e) { rate = 0; }
  let perSecond = 0, how = '';
  if (drain && drain.perShot && rate > 0) { perSecond = drain.perShot * rate; how = drain.perShot + ' energy a shot'; }
  else if (drain && drain.perSecond > 0 && !drain.resource && !drain.per) { perSecond = drain.perSecond; how = drain.perSecond + ' energy a second while it is out'; }
  else if (PLANNER_CAST_EACH[x.ability] && Number(ab.cost) > 0 && rate > 0) { perSecond = Number(ab.cost) * rate; how = ab.cost + ' energy a cast' + (x.ability === 'Landslide' ? ' (less on a combo)' : ''); }
  if (!(perSecond > 0)) return 'The energy ' + r.weapon.name + ' uses is not worked out.';
  return 'Energy: ' + how + (drain && drain.perSecond ? ' at 100% Efficiency and Duration' : ', about ' + n(perSecond) + ' a second with this build at 100% Efficiency') + (dps > 0 ? ': ' + n(dps / perSecond) + ' damage for each energy.' : '.');
}
// Plan 20 11b item 15 (s48): how a weapon you do not own is got, in a sentence, from what Ganesha already reads (the
// Market's prices, the dojo labs' research, the shops, the drop tables). '' while those are still being read.
function plannerWhereFrom(w) {
  if (typeof ganeshaMarket === 'undefined' || typeof PantheonGoals === 'undefined' || !w) return '';
  if (ganeshaMarket === null) loadGaneshaMarket().then(plannerRedraw);
  if (ganeshaResearch === null) loadGaneshaResearch().then(plannerRedraw);
  if (ganeshaVendors === null) loadGaneshaVendors().then(plannerRedraw);
  if (ganeshaMarket === null || ganeshaResearch === null || ganeshaVendors === null) return '';
  const n = v => Math.round(v).toLocaleString(PantheonFormat.locale()), bits = [];
  const m = ganeshaMarket ? ganeshaMarket[w.name] : null;
  const lab = ganeshaResearch ? PantheonGoals.researchText(ganeshaResearch, w.name, m ? m.bp : 0) : '';
  if (lab) bits.push(lab);
  else if (m && m.bp) bits.push('Its blueprint is in the Market for ' + n(m.bp) + ' credits');
  if (m && m.plat) bits.push((bits.length ? 'or the Market sells it built' : 'The Market sells it built') + ' for ' + n(m.plat) + ' platinum');
  const offers = ganeshaVendors ? PantheonGoals.offersFor(ganeshaVendors, w.uniqueName, w.uniqueName) : [];
  if (offers.length) bits.push(offers.slice(0, 2).map(o => PantheonGoals.offerText(o)).join('; '));
  // Kuva, Tenet and Coda weapons come from their own enemies (the wiki's Kuva Lich, Sister of Parvos and Technocyte
  // Coda pages), not from a shop or a drop table.
  const family = (/(^|\s)(Kuva|Tenet|Coda)\s/.exec(w.name) || [])[2];
  if (family && !bits.length) bits.push(family === 'Kuva' ? 'It comes from a Kuva Lich that carries it: defeat the Lich to take the weapon'
    : family === 'Tenet' ? 'It comes from a Sister of Parvos that carries it (some Tenet melee weapons are sold by Ergo Glast for Corrupted Holokeys)' : 'It comes from the Technocyte Coda: defeat one that carries it, or buy it from Eleanor with Live Heartcells');
  if (typeof dropIndex !== 'undefined' && dropIndex && typeof PantheonDrops !== 'undefined') {
    // (A drop row that only repeats a shop already named, as a syndicate's offering does, is left out.)
    const shops = offers.map(o => String(o.shop || '')).filter(Boolean);
    const drops = PantheonDrops.sourcesFor(dropIndex, w.name + ' Blueprint').concat(PantheonDrops.sourcesFor(dropIndex, w.name)).filter(s => !shops.some(sh => String(s.where || '').startsWith(sh))).sort((a, b) => (Number(b.chance) || 0) - (Number(a.chance) || 0));
    if (drops.length) bits.push((/ Prime$| Prime /.test(w.name) ? 'Its blueprint comes from Void relics, such as ' : 'It drops: ') + drops.slice(0, 2).map(s => s.where + (s.chance != null ? ' (' + (Math.round(Number(s.chance) * 100) / 100) + '%)' : '')).join('; ')
      + (drops.length > 2 ? ', and ' + (drops.length - 2) + ' more' : ''));
  }
  if (Number(w.masteryReq) > 0) bits.push('Needs Mastery Rank ' + w.masteryReq);
  if (!bits.length || (bits.length === 1 && /^Needs Mastery/.test(bits[0]))) {
    // Nothing in Pantheon's own data: what the weapon's wiki page says, for the weapons that table covers (s50).
    const said = typeof wiki !== 'undefined' && wiki && wiki.acquisition && Array.isArray(wiki.acquisition[w.name]) ? wiki.acquisition[w.name] : null;
    if (said && said.length) return 'The WARFRAME Wiki says: ' + said.map(t => (/[.!?\u2026)]$/.test(t) ? t : t + '.')).join(' ') + (bits.length ? ' ' + bits[0] + '.' : '');
    bits.unshift('Pantheon knows no shop, lab or drop for it: it may come from a quest, an event, Baro Ki\'Teer or a syndicate (look it up in M\u00edmir)');
  }
  return bits.join('. ') + '.';
}
// Plan 20 11b item 13 (s48): what a suggestion's Incarnon form still needs when yours has none: where the Genesis
// adapter comes from, and whether this week's Steel Path Circuit offers this weapon's (the world state's Circuit
// choices, by short name). The weapons that are Incarnons by themselves need no adapter. '' when nothing is needed.
// Plan 20 step 5 (s50): what installing the adapter takes and the evolution challenges, as the wiki's page lists them.
function plannerIncarnonCosts(w) {
  const t = typeof wiki !== 'undefined' && wiki && wiki.incarnonIcons, text = t && typeof PantheonIncarnon !== 'undefined' && PantheonIncarnon.costsOf ? PantheonIncarnon.costsText(PantheonIncarnon.costsOf(t, w.name)) : '';
  return text ? ' ' + text + ' (WARFRAME Wiki)' : '';
}
// What Valence Fusion takes to get a suggestion's bonus element on your own weapon (PantheonPlanner.valencePlan).
function plannerValenceNeed(w, own, want) {
  const P = PantheonPlanner, plan = P.valencePlan(own, want);
  if (!plan.needed) return '';
  const from = P.valenceCopySource(w), copies = plan.fusions === 1 ? 'one more copy of the weapon' : plan.fusions + ' more copies of the weapon, one a fusion';
  const head = 'Your ' + w.name + ' has ' + plannerValenceText(own) + '; this build counts ' + want.element + ' at ' + want.percent + '%. ';
  const body = plan.sameElement
    ? 'Valence Fusion gets there in ' + plan.fusions + PantheonFormat.word(plan.fusions, ' fusion', ' fusions') + ' (' + copies + '): each gives the higher of the two bonuses times 1.1' + (plan.steps.length > 1 ? ', so ' + plan.steps.map(p => p + '%').join(', then ') : '') + '.'
    : 'A Valence Fusion with a copy that has ' + want.element + ' lets you keep ' + want.element + ', at ' + plan.first + '% after that first fusion' + (plan.fusions > 1 ? '; reaching ' + want.percent + '% takes ' + plan.fusions + ' fusions in all (' + copies + ')' : '') + '. At rank 40 (5 Forma) Valence Override changes the element and keeps the percent.';
  const lost = typeof PantheonGuard !== 'undefined' ? ' Cannot be undone: ' + PantheonGuard.step('valenceFusion').loses : '';
  return head + body + (from ? ' A copy comes from ' + from + '.' : '') + ' A copy with a higher bonus than the lowest (25%) can save fusions.' + lost;
}
const PLANNER_OWN_INCARNONS = ['Laetum', 'Phenmor', 'Praedos', 'Felarx', 'Innodem', 'Onos', 'Ruvox'];
function plannerIncarnonNeed(w) {
  if (!w || w.exalted || planner.owned || plannerHasIncarnon(w, true)) return '';
  if (!(plannerIncarnonMode(w) || plannerMeleeForm(w))) return '';
  if (PLANNER_OWN_INCARNONS.includes(w.name)) return 'Its Incarnon form is counted: ' + w.name + ' is an Incarnon by itself (no adapter), and its own challenges unlock the form and its perks.' + plannerIncarnonCosts(w);
  const squash = s => PantheonCodex.nameKey(s);
  const family = squash(w.name.replace(/\b(Prime|Vandal|Wraith|Prisma|Kuva|Tenet|Coda|Mara|Sancti|Synoid|Telos|Rakta|Secura|Vaykor|Dex|MK1-)/gi, ''));
  const world = typeof boosterState !== 'undefined' && boosterState ? boosterState.world : null;
  const circuit = world && world.circuit && Number(world.circuit.to) > Date.now() && (world.circuit.hard || []).length ? world.circuit : null;
  const names = circuit ? circuit.hard.map(c => String(c).replace(/([a-z])([A-Z])/g, '$1 $2')) : [];
  const offered = circuit ? circuit.hard.some(c => squash(c) === family) : null;
  return 'Its Incarnon form is counted, and yours has none yet. The Genesis adapter comes from the Steel Path Circuit, which offers a few weapons\' adapters each week'
    + (offered === true ? ': this week\'s choices include this weapon\'s.' : offered === false ? '; this week it offers ' + names.join(', ') + ', not this one.' : '.')
    + ' After that the weapon\'s own challenges unlock its perks.' + plannerIncarnonCosts(w);
}
// A Kuva/Tenet/Coda weapon's bonus element: { fixed } (owned, with "only what I own": its own element and percent),
// { choices } (every element at 60%, the search picks), or {} (no bonus element).
function plannerValence(w, ownedOnly) {
  const P = PantheonPlanner;
  if (!P.takesValence(w)) return {};
  const own = plannerOwnedWeapon(w);
  if (ownedOnly && own && own.valence && own.valence.element) return { fixed: { element: own.valence.element, percent: own.valence.percent } };
  return { choices: P.valenceChoices(P.VALENCE_MAX) };
}
const plannerValenceText = v => (v && v.element ? v.element + ' ' + v.percent + '%' : '');

// The highest rank of a mod or arcane the account holds, or null.
// (2026-12-23, the Warframe tab's redraw) Worked out once for each list of the account's mods, not by a search of the
// whole list for every mod on every redraw: the page builds a new account (and a new account.mods) on every import,
// merge, switch of account and EE.log reading, and nothing edits account.mods in place, so a new list is a new answer.
// As before, the first entry of a type counts.
let plannerOwnedRanks = null;   // { mods: the account.mods it was made from, byId: Map id -> rank or null }
function plannerOwnedRank(id) {
  if (!account || !Array.isArray(account.mods)) return null;
  if (!plannerOwnedRanks || plannerOwnedRanks.mods !== account.mods) {
    const byId = new Map();
    for (const m of account.mods) {
      if (!m || byId.has(m.type)) continue;
      const ranks = Object.keys(m.ranks || {}).map(Number).filter(n => (m.ranks[n] || 0) > 0);
      byId.set(m.type, ranks.length ? Math.max(...ranks) : null);
    }
    plannerOwnedRanks = { mods: account.mods, byId };
  }
  const r = plannerOwnedRanks.byId.get(id);
  return r == null ? null : r;
}

// What a weapon can take, with the rank each is counted at: every fitting mod at its top rank (everything), or the
// account's own at the highest rank owned (owned only). Mods whose text changes nothing the maths counts are left out.
function plannerCandidates(idx, w, ownedOnly) {
  const W = PantheonWeapon, top = m => PantheonOmoikane.topRank(m);
  const rankOf = m => (ownedOnly ? plannerOwnedRank(m.uniqueName) : top(m));
  const counted = (m, r) => { try { const fx = W.modEffects(m, r); return fx.always.length + fx.conditional.reduce((s, c) => s + c.effects.length, 0) > 0; } catch (e) { return false; } };
  const mods = [], exilus = [], arcanes = [];
  // An exalted weapon refuses some mods a normal weapon of its kind takes, and four have no Exilus slot (plan 23).
  const X = w.exalted && typeof PantheonAbilities !== 'undefined' && PantheonAbilities.exaltedRefuses ? PantheonAbilities : null;
  const noExilus = !!X && !X.exaltedSlots(w.name).exilus;
  for (const m of idx.mods) {
    if (m.type === 'STANCE' || m.type === 'AURA' || !W.modFits(m, w)) continue;
    if (X && (X.exaltedRefuses(w.name, m) || (noExilus && m.isUtility))) continue;
    const r = rankOf(m);
    if (r == null || !counted(m, r)) continue;
    (m.isUtility ? exilus : mods).push({ mod: m, rank: r });
  }
  for (const a of idx.arcanes) {
    if (!W.arcaneFits(a, w) || (X && X.exaltedRefuses(w.name, a))) continue;
    const r = ownedOnly ? plannerOwnedRank(a.uniqueName) : (a.levelStats.length - 1);
    if (r != null) arcanes.push({ mod: a, rank: r });
  }
  return { mods, exilus, arcanes };
}

// Capacity: rank 30 with a Catalyst (an owned weapon: its own rank and Catalyst). The slots carry the weapon's real
// polarities (weaponSlotPolarities: your correction from Hephaestus, else your Forma and the weapon's own from the
// wiki); mods go where they fit (PantheonCapacity.fitBuild). With Forma allowed, each mod still without a matching
// slot takes one Forma. Returns { room(build), forma(build), from } (from: where the polarities came from).
function plannerRoom(w) {
  const C = PantheonCapacity;
  const owned = account && account.arsenal ? forgeOwnedFor(w) : null;
  const rank = owned ? owned.rank : 30, doubled = owned ? (owned.features || []).includes('Catalyst/Reactor') : true;
  const mr = account && account.summary ? account.summary.mr : 0;
  const wp = typeof weaponSlotPolarities === 'function' ? weaponSlotPolarities(w, null) : { mods: [], exilus: '', from: 'none' };
  const fitOf = b => {
    const list = (b.mods || []).filter(Boolean);
    const f = C.fitBuild({ pool: wp.mods, exilus: wp.exilus, mods: list.map(s => s.mod.polarity), exilusMod: b.exilus ? b.exilus.mod.polarity : '', forma: planner.forma });
    return { f, slots: list.map((s, i) => ({ mod: s.mod, rank: s.rank, polarity: f.mods[i] })).concat(b.exilus ? [{ mod: b.exilus.mod, rank: b.exilus.rank, polarity: f.exilus }] : []) };
  };
  return {
    room: b => C.capacity({ rank, masteryRank: mr, doubled, slots: fitOf(b).slots }).remaining,
    forma: b => fitOf(b).f.forma,
    // The build as the build grid draws it (plan 22 step 4): each mod on the slot polarity it was fitted to, and the
    // same capacity the planner counted.
    grid: b => { const x = fitOf(b); return Object.assign(PantheonBlocks.gridFromBuild(b, x.f, 1), { capacity: C.capacity({ rank, masteryRank: mr, doubled, slots: x.slots }) }); },
    from: wp.from
  };
}
// A suggested weapon build as mod cards, laid out like the upgrade screen (Exilus on top, the mods, the arcane).
// The stance is not in it: the planner picks one for the attacks but does not count its capacity.
function plannerBuildGrid(r) {
  const g = plannerRoom(r.weapon).grid(r.build);
  return buildGrid({ kind: 'gun', capacity: g.capacity, exilus: g.exilus, mods: g.mods, arcanes: g.arcanes, width: 118 });
}

// gameOnly: the part of the key the bests found in the whole game depend on (not the account, not "Only what I
// own"): those are kept apart, so a new mod on the account does not send the planner through every weapon again.
function plannerKey(gameOnly) {
  const s = planner.scoring;
  // v2: Kuva/Tenet/Coda bonus elements counted (bests found before them are stale).
  // v3: reach (crowd, falloff, melee styles, Incarnon form); the crowd is part of what 10 means. v4: the wiki's
  // multi-target rules (chains, beams, clouds, punch-through) per attack. v5: Incarnon evolution perks. v7 (s35): the
  // form's time from its charge rule, stance combos, heavy slams, the melee forms' extra attacks, chains on other
  // beams, pellets, reloads, more perks, the wiki corrections to the attack table. v8: the wiki's table of mods that
  // cannot be fitted together (bests found with such pairs are stale).
  // v9: the weapons' real slot polarities (their own, your Forma, your corrections) in capacity and Forma.
  // v10 (s48): mods for semi-automatic weapons only are no longer fitted to other triggers.
  // v13: Melee Influence spreads the hit's damage of each element.
  return ['v13', JSON.stringify(typeof savedSlotPolaritiesAll === 'function' ? Object.entries(savedSlotPolaritiesAll()).map(([k, v]) => [k, v.mods, v.exilus]) : []), catalogueBuild, planner.slot, planner.target, planner.level, planner.steelPath ? 'sp' : '', planner.forma ? 'f' : '', JSON.stringify(PantheonPlanner.crowdOf(planner.profile)), JSON.stringify(s.measures), JSON.stringify(s.ccWeights), JSON.stringify(s.survivalWeights), JSON.stringify(Object.assign({}, s.fight, { outsideFrame: undefined })), JSON.stringify(s.caps || {})].concat(gameOnly ? [] : [account && account.summary ? account.mods.length + '/' + (account.arsenal || []).length : 0]).join('|');
}

// The bench a build is measured against: the target, its level and Steel Path, and with "Count status effects" the
// status fight (damage over time, Viral and Corrosive on later hits, Blast; about 6 times slower).
// strip: the armour already removed from the target (the fight's setting, 0-100).
function plannerStrip() { return Math.max(0, Math.min(100, Number(planner.scoring.fight && planner.scoring.fight.strip) || 0)); }
function plannerBench() { return { name: planner.target, level: planner.level, steelPath: planner.steelPath, status: !!(planner.scoring.fight && planner.scoring.fight.status), strip: plannerStrip() }; }

// A weapon's measure: Hephaestus's damage against the bench, counting at most one kill per shot (a build that kills
// in one shot has a time to kill near 0, and overkill would otherwise read as endless damage: the target's health and
// shields x shots a second).
// Then its reach (multi-target, plan 20): every attack's share of the damage, its enemies hit in the profile's crowd
// (blasts, punch-through, melee swings with follow-through), falloff at the crowd's distance, the melee attack style
// (normal, heavy, slam), and the Incarnon form for the share of time set (a gun whose wiki attacks list one; with
// "Only what I own", only when your weapon has its Incarnon). Weapon power is the single-target and crowd damage
// blended by the crowd's share; each keeps one kill per attack and enemy as its ceiling.
// The weapon's own punch-through comes from Hephaestus's slot table when it is loaded.
function plannerIncarnonMode(w) {
  const split = wiki && wiki.weaponAttacks ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null;
  const form = split ? split.modes.filter(m => /Incarnon/i.test(m.name)) : [];
  return form.length ? { name: 'Incarnon Form', fromDe: false, attacks: [].concat(...form.map(m => m.attacks)) } : null;
}
function plannerHasIncarnon(w, ownedOnly) {
  if (!ownedOnly) return true;
  const own = plannerOwnedWeapon(w);
  return !!own && ((own.features || []).includes('Incarnon') || own.incarnonRank != null);
}
// The Incarnon perks a weapon can take here: with its adapter (or an Incarnon weapon) on the account, or anything
// with "Only what I own" off; [] otherwise.
function plannerPerkTiers(w, ownedOnly) {
  const mineOnly = ownedOnly == null ? planner.owned : ownedOnly;
  if (typeof PantheonIncarnon === 'undefined' || !plannerHasIncarnon(w, mineOnly)) return [];
  const tiers = PantheonIncarnon.tiersFor(w.name);
  // "Only what I own": the evolutions you chose in the game (your account's SkillTree), where it names one; a tier
  // it does not name keeps every choice.
  const own = mineOnly ? plannerOwnedWeapon(w) : null;
  const mine = own && own.skillTree && PantheonIncarnon.fromSkillTree ? PantheonIncarnon.fromSkillTree(w.name, own.skillTree) : [];
  return tiers.map((choices, i) => (mine[i] ? choices.filter(c => c.id === mine[i].id) : choices));
}
// A melee weapon's Incarnon form (PantheonIncarnon.MELEE_FORMS: what the pages give), or null. Its length comes from
// the wiki's weapon data (weapon-extras.json incarnonSeconds) when it has one.
function plannerMeleeForm(w) {
  const f = typeof PantheonIncarnon !== 'undefined' && w && w.productCategory === 'Melee' ? PantheonIncarnon.meleeFormOf(w.name) : null;
  const x = plannerExtras(w);
  return f && x && Number(x.incarnonSeconds) > 0 ? Object.assign({}, f, { seconds: Number(x.incarnonSeconds) }) : f;
}
// The wiki's extras for a weapon (weapon-extras.json: Incarnon charges, melee form length, spread, class), or null.
function plannerExtras(w) { return w && wiki && wiki.weaponExtras ? wiki.weaponExtras[w.uniqueName] || null : null; }
// The stance a melee weapon is measured with (fight.stance): 'none', a stance's name, or 'best': the best combo of the
// best stance for its class (with "Only what I own", of the stance mods you own). { name, combo } or null.
function plannerStance(w, ownedOnly) {
  const f = planner.scoring.fight || {};
  if (!w || w.productCategory !== 'Melee' || f.stance === 'none' || !wiki || !wiki.stances) return null;
  // An exalted melee weapon's stance is built in (the wiki files it under the weapon's name): that one, always.
  if (w.exalted && !w.exalted.plain) {
    const base = w.name.split(' ').filter(p => p !== 'Prime' && p !== 'Umbra').join(' ');
    const own = Object.values(wiki.stances).find(s => s && (s.class === base || s.name === base));
    return (own && PantheonPlanner.stancesFor(wiki.stances, own.class).find(s => s.name === own.name)) || null;
  }
  const x = plannerExtras(w), cls = (x && x.class) || (wiki.weaponSlots && wiki.weaponSlots[w.uniqueName] && wiki.weaponSlots[w.uniqueName].class)
    || (w.exalted && typeof PantheonCapacity !== 'undefined' && PantheonCapacity.exaltedStanceClass ? PantheonCapacity.exaltedStanceClass(w.name) : '')
    // (wave F [26]) a Zaw is in no wiki class table: its strike's kind of weapon for the grip is its stance class
    || (typeof PantheonModular !== 'undefined' && PantheonModular.stanceClass ? PantheonModular.stanceClass(w) : '') || '';
  let list = PantheonPlanner.stancesFor(wiki.stances, cls);
  if (ownedOnly == null ? planner.owned : ownedOnly) {
    const stanceMods = typeof forgeList === 'function' ? forgeList('ExportUpgrades').filter(m => m.type === 'STANCE') : [];
    list = list.filter(s => { const m = stanceMods.find(u => u.name === s.name); return m && plannerOwnedRank(m.uniqueName) != null; });
  }
  if (f.stance && f.stance !== 'best') return list.find(s => s.name === f.stance) || null;
  return list[0] || null;
}
// The gun form's attacks with the perks on: base damage to the main (first) hit, crit and status to every attack.
function plannerFormWithPerks(form, perks, skip, when) {
  if (!perks.length) return form;
  return Object.assign({}, form, { attacks: form.attacks.map((a, i) => Object.assign({}, a, { weapon: PantheonIncarnon.applyPerks(a.weapon, perks, true, i === 0, skip, when, a.name) })) });
}
const plannerAddSum = (b, s) => {
  if (!s || !Object.keys(s).length) return b;
  const out = Object.assign({}, b.extraSum || {});
  for (const [k, v] of Object.entries(s)) out[k] = (out[k] || 0) + v;
  return Object.assign({}, b, { extraSum: out });
};
// One way of using the weapon, with the chosen perks: the normal attack (inForm false) or the Incarnon form (true;
// the gun form from the attack table, the melee form from the pages). The perks' record changes go on the weapon
// record, their engine sums (and the melee form's) on the build; perks worked out from the build itself (headshots,
// statuses, magazine, crowd...) take a second pass on the first pass's result.
function plannerModeEval(w, status, perks, inForm, skip) {
  const f = planner.scoring.fight || {}, when = f.perkWhen || {}, I = typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon : null;
  const gunForm = inForm ? plannerIncarnonMode(w) : null, mForm = inForm && !gunForm ? plannerMeleeForm(w) : null;
  if (inForm && !gunForm && !mForm) return () => null;
  let rec = w, formMode = null;
  if (gunForm) formMode = plannerFormWithPerks(gunForm, perks, skip, when);
  else if (I && (perks.length || mForm)) rec = I.formRecord(perks.length ? I.applyPerks(w, perks, inForm, true, skip, when) : w, mForm);
  const staticSum = I ? I.perksSum(perks, inForm, skip, when) : {};
  if (mForm) for (const [k, v] of Object.entries(mForm.sum || {})) staticSum[k] = (staticSum[k] || 0) + v;
  // What else the perks and the form change (s35): blast radius and cloud length, the melee form's extra attacks,
  // Slash statuses on Impact ones; and the stance the melee weapon is measured with.
  const live = perks.filter(x => x && !(skip || []).includes(x.id) && !(x.mode === 'normal' && inForm) && !(x.mode === 'form' && !inForm));
  const rm = I ? I.reachMods(live, inForm, when, Number(w.magazineSize) || 0) : { radiusScale: 1, cloudScale: 1 };
  const run = plannerEvaluatorMode(rec, status, formMode, { radiusScale: rm.radiusScale, cloudScale: rm.cloudScale,
    formHits: mForm && I ? I.formHits(mForm, live) : [], slashOnImpact: I ? I.slashOnImpact(live) : 0, stance: plannerStance(w) });
  const deriving = perks.filter(x => x && x.derive);
  const crowd = PantheonPlanner.crowdOf(planner.profile);
  const baseRec = formMode ? formMode.attacks[0].weapon : rec;
  return b => {
    const ev = run(plannerAddSum(b, staticSum));
    if (!deriving.length || !ev || !ev.result) return ev;
    const res = ev.result, P = PantheonPlanner;
    const st = P.statusTypesOn(res, []);
    const el = st.types.find(x => x.type === 'Electricity');
    const firstName = res.attacks && res.attacks[0] ? res.attacks[0].name : '';
    const rule = firstName ? P.reachRule(w.name, firstName, 0) : null;
    const d = I.derivePerks(deriving, {
      res, hs: (Number(f.weakPointShare) || 0) / 100, crowd, procs: P.procsPerSecond(res), statusCount: st.count, electricShare: el ? el.share : 0,
      punch: (Number(res.punchThrough) || 0) + (rule && rule.punchThrough ? rule.punchThrough : 0), inForm, when, hitsToKill: ev.hitsToKill, style: f.meleeAttack || 'normal',
      base: { totalDamage: Number(baseRec.totalDamage) || 0, criticalMultiplier: Number(baseRec.criticalMultiplier) || 1, multishot: Number(baseRec.multishot) || 1, procChance: Number(baseRec.procChance) || 0, criticalChance: Number(baseRec.criticalChance) || 0 }
    });
    if (!Object.keys(d.sum).length) return ev;
    const all = Object.assign({}, staticSum);
    for (const [k, v] of Object.entries(d.sum)) all[k] = (all[k] || 0) + v;
    const ev2 = run(plannerAddSum(b, all));
    return ev2 ? Object.assign({}, ev2, { derived: d.lines }) : ev;
  };
}
// Three states of an Incarnon weapon (owner s34): the base weapon (no adapter, no perks), with the adapter (the
// perks on the normal attack) and in the form (the perks on the form). Each is { singleDps, crowdDps } or null.
function plannerIncarnonStates(r) {
  const w = r.weapon, perks = (r.build.perks || []).filter(Boolean);
  const hasForm = !!(plannerIncarnonMode(w) || plannerMeleeForm(w));
  if (!hasForm && !perks.length) return null;
  const b = Object.assign({}, r.build, { perks: [] });
  const pick = ev => (ev && ev.reach ? { singleDps: ev.reach.singleDps, crowdDps: ev.reach.crowdDps } : null);
  try {
    return {
      base: pick(plannerModeEval(w, null, [], false, [])(b)),
      adapter: pick(plannerModeEval(w, null, perks, false, [])(b)),
      form: hasForm ? pick(plannerModeEval(w, null, perks, true, [])(b)) : null
    };
  } catch (e) { return null; }
}
function plannerEvaluator(w, status, ownedOnly) {
  const f = planner.scoring.fight || {};
  const own = ownedOnly == null ? planner.owned : ownedOnly;
  const adapter = plannerHasIncarnon(w, own);
  const mForm = plannerMeleeForm(w);
  // The time in the form: from its charge rule (s35, default) or the share you set.
  const fromCharge = f.incarnonFrom !== 'set';
  const hasForm = (fromCharge || Number(f.incarnonShare) > 0) && adapter && !!(plannerIncarnonMode(w) || mForm);
  const setShare = Math.max(0, Math.min(1, Number(f.incarnonShare) || 0));
  const extras = plannerExtras(w);
  const uptime = (a, c, perks) => {
    if (!fromCharge) return { share: setShare, text: 'Incarnon form ' + Math.round(setShare * 100) + '% of the time (your setting)' };
    const P = PantheonPlanner, I = typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon : null;
    const u = mForm ? P.meleeUptime(mForm.seconds, mForm.entryCombo || 6, c.result, f, (Number(c.result.fireRate) || 0) * (Number(c.result.strikeFactor) || 1) * ((c.reach && c.reach.pointsPerHit) || 1))
      : P.incarnonUptime(w.name, extras && extras.incarnon, a.result, c.result, (Number(f.weakPointShare) || 0) / 100, I ? I.chargeGainScale(perks) : 1);
    return u || { share: setShare, fromSetting: true, text: 'Incarnon form ' + Math.round(setShare * 100) + '% of the time (its charge rule is not in the wiki\'s data: your setting)' };
  };
  const crowd = PantheonPlanner.crowdOf(planner.profile);
  // One pair of evaluators per choice of perks (and perks left out because their crit condition fails).
  const pairs = new Map();
  const pairFor = (perks, skip) => {
    const key = perks.map(x => x.id).join(',') + '|' + skip.join(',');
    if (!pairs.has(key)) pairs.set(key, { normal: plannerModeEval(w, status, perks, false, skip), inForm: hasForm ? plannerModeEval(w, status, perks, true, skip) : null });
    return pairs.get(key);
  };
  // Where the numbers come from (E2, s36): the time in the form, by how it was worked out.
  const upSources = up => {
    if (!fromCharge || up.fromSetting) return [{ kind: 'judgement', what: 'time in the Incarnon form ' + Math.round(setShare * 100) + '% (your setting)' }];
    if (mForm) return [{ kind: 'rule', what: w.name + '\'s Incarnon form: entered at ' + mForm.entry + ', ' + mForm.seconds + ' s', page: mForm.source || w.name },
      { kind: 'judgement', what: 'a steady fight: the melee form re-entered as soon as the combo is back (the first entry not counted)' }].concat((mForm.hits || []).length ? [{ kind: 'judgement', what: 'the form\'s extra attacks counted like the weapon\'s own hits (its mods, damage types and crits)' }] : []);
    return [{ kind: 'wiki', what: 'Incarnon charge per hit and charges', page: 'Module:Weapons/data' }, { kind: 'judgement', what: 'a steady fight: the Incarnon form\'s first fill not counted' }];
  };
  const val = plannerValence(w, own);
  const withSources = (ev, perks, skip) => {
    if (!ev) return ev;
    const more = [];
    if (plannerStrip() > 0) more.push({ kind: 'judgement', what: plannerStrip() + '% of the enemy\'s armour already removed (your setting)' });
    if (w.exalted) {
      more.push(...(w.exaltedSources || []), { kind: 'rule', what: 'the mods an exalted weapon refuses', page: 'Exalted Weapon' });
      if (!w.exalted.plain) more.push({ kind: 'judgement', what: 'Ability Strength ' + Math.round(w.exalted.strength * 100) + '% (your setting)' });
    }
    for (const x of perks) if (!skip.includes(x.id)) more.push(...PantheonPlanner.perkSources(x));
    if (ev.valencePercent != null && !val.fixed) more.push({ kind: 'judgement', what: 'bonus element at ' + ev.valencePercent + '% (Valence Fusion\'s top; yours may be lower)' });
    return Object.assign({}, ev, { sources: PantheonPlanner.mergeSources(ev.sources, more) });
  };
  return b => {
    const perks = adapter && typeof PantheonIncarnon !== 'undefined' ? (b.perks || []).filter(Boolean) : [];
    let pr = pairFor(perks, []), skip = [];
    let a = pr.normal(b);
    // A perk that counts only under a crit chance (Prelude of Might) is left out when the build's crit chance is past it.
    const capped = perks.filter(x => x.fx.ccBelow);
    if (capped.length && a && a.result) {
      skip = capped.filter(x => (Number(a.result.critChance) || 0) >= x.fx.ccBelow).map(x => x.id);
      if (skip.length) { pr = pairFor(perks, skip); a = pr.normal(b); }
    }
    const done = ev => withSources(ev && b.valence && b.valence.element ? Object.assign({}, ev, { valencePercent: b.valence.percent }) : ev, perks, skip);
    const inForm = pr.inForm;
    if (!a || !a.reach || !inForm) return done(a);
    const c = inForm(b);
    if (!c || !c.reach) return done(a);
    // A form that does less than the normal attack here is not used (you choose when to transform).
    if (!(c.dps > a.dps)) return done(Object.assign({}, a, { reach: Object.assign({}, a.reach, { incarnon: 'Incarnon form not counted: ' + Math.round(c.dps).toLocaleString(PantheonFormat.locale()) + ' a second in form, less than without it here' }) }));
    const up = uptime(a, c, perks), share = Math.max(0, Math.min(1, up.share));
    if (share <= 0) return done(Object.assign({}, a, { reach: Object.assign({}, a.reach, { incarnon: up.text }), sources: PantheonPlanner.mergeSources(a.sources, upSources(up)) }));
    const mix = k => (1 - share) * a.reach[k] + share * c.reach[k];
    const reach = Object.assign({}, a.reach, { singleDps: mix('singleDps'), crowdDps: mix('crowdDps'), targets: mix('targets'), stanceCc: mix('stanceCc'),
      incarnon: up.text + ' (' + Math.round(c.reach.singleDps).toLocaleString(PantheonFormat.locale()) + ' a second in form against one target)' +
        (mForm ? ' (the form: ' + [mForm.sum.damage ? '+' + Math.round(mForm.sum.damage * 100) + '% melee damage' : '', mForm.sum.range ? '+' + mForm.sum.range + ' m range' : '', mForm.sum.fireRate ? '+' + Math.round(mForm.sum.fireRate * 100) + '% attack speed' : ''].filter(Boolean).join(', ') + '; entered at ' + mForm.entry + ', for ' + mForm.seconds + ' s' + (mForm.extra ? '; not counted: ' + mForm.extra : '') + ')' : '') +
        (planner.owned ? '' : '; needs its Incarnon (the Genesis adapter on a base weapon)'),
      lines: a.reach.lines.concat(c.reach.lines.map(x => 'in form, ' + x)) });
    return done(Object.assign({}, a, { dps: PantheonPlanner.blendReach(reach.singleDps, reach.crowdDps, crowd.share), reach, incarnon: { share, form: c },
      sources: PantheonPlanner.mergeSources(a.sources, c.sources, upSources(up)) }));
  };
}
// w may carry the Incarnon perks (PantheonIncarnon.applyPerks); every build is worked out on it.
// extra (s35): { radiusScale, cloudScale (perks), formHits (a melee form's extra attacks), slashOnImpact (Flashing
// Bleed), stance (plannerStance) }. Also counted here: pellets landing on several enemies (the wiki's spread), reloads in
// the direct-hit damage (not with the status fight, which has its own), chains on the attacks that chain.
function plannerEvaluatorMode(w, status, formMode, extra) {
  const x = extra || {};
  const tools = formMode ? ledgerTools(w, () => formMode) : ledgerTools(w), bench = plannerBench();
  if (status != null) bench.status = !!status;
  const rec = wiki.enemies[planner.target], t = rec ? PantheonWeapon.scaleEnemy(rec, planner.level, planner.steelPath) : null;
  const hp = t ? (Number(t.health) || 0) + (Number(t.shield) || 0) : 0;
  const f = planner.scoring.fight || {};
  const crowd = PantheonPlanner.crowdOf(planner.profile);
  const ownPunch = typeof forgeOwnPunchThrough === 'function' ? forgeOwnPunchThrough(w) : null;
  const melee = w.productCategory === 'Melee';
  const xw = plannerExtras(w);
  const spread = xw && Array.isArray(xw.spread) ? (Number(xw.spread[0]) + Number(xw.spread[1])) / 2 : 0;
  const withReach = (b, ev) => {
    if (!ev || !ev.result || !t) return ev;
    let r = ev.result;
    const P = PantheonPlanner, hsShare = (Number(f.weakPointShare) || 0) / 100;
    // Each attack's share of the damage to one target (direct hits).
    let parts;
    const cloud = p => (Number(x.cloudScale) > 0 && /Cloud/i.test(p.name || '') ? x.cloudScale : 1);
    if (r.attacks) {
      const vs = r.attacks.map(p => PantheonWeapon.versusTarget(p.result, t, wiki.damage, plannerStrip()));
      const tot = vs.reduce((s, v) => s + v.healthDps + v.shieldDps, 0) || 1;
      // With the wiki's multi-target rule for the attack, when it has one (chains, beams, clouds, punch-through).
      parts = r.attacks.map((p, i) => ({ name: p.name, shotType: p.shotType, falloff: p.falloff, punchThrough: p.punchThrough, scale: cloud(p), share: (vs[i].healthDps + vs[i].shieldDps) / tot,
        rule: P.reachRule(w.name, p.name, hsShare) }));
    } else parts = [{ name: melee ? 'swing' : 'hit', shotType: null, falloff: null, share: 1, rule: melee ? null : P.reachRule(w.name, '', hsShare) }];
    const style = melee ? P.meleeStyle(r, PantheonWeapon.versusTarget(r, t, wiki.damage, plannerStrip()), f, x.stance) : null;
    const reachOpts = { crowd, wideWidth: f.wideWidth, punchThrough: (Number(r.punchThroughAdded) || 0) + (Number(ownPunch) || 0), radiusScale: x.radiusScale,
      pellets: !melee && spread > 0 ? { multishot: Number(r.multishot) || 1, spread } : null,
      melee: melee ? { range: r.meleeExtra && r.meleeExtra.range != null ? r.meleeExtra.range : 1.5, followThrough: w.followThrough != null ? Number(w.followThrough) : 1 } : null, area: null };
    let rc = P.reach(parts, reachOpts);
    // Slams over their radius; heavy slams' rebuilding swings keep a swing's reach (slamShare of the damage is slams).
    if (style && style.area) {
      const ra = P.reach(parts, Object.assign({}, reachOpts, { melee: null, area: style.area }));
      const s = style.slamShare != null ? Math.max(0, Math.min(1, style.slamShare)) : 1;
      rc = s >= 1 ? ra : { single: s * ra.single + (1 - s) * rc.single, crowd: s * ra.crowd + (1 - s) * rc.crowd, targets: s * ra.targets + (1 - s) * rc.targets,
        lines: ra.lines.map(l => 'slam, ' + l).concat(rc.lines.map(l => 'between slams, ' + l)),
        basis: Object.assign({}, ...Object.keys(ra.basis).map(k2 => ({ [k2]: k2 === 'rules' ? ra.basis.rules.concat(rc.basis.rules.filter(y => !ra.basis.rules.includes(y))) : k2 === 'wideSetting' ? ra.basis[k2] : ra.basis[k2] || rc.basis[k2] }))) };
    }
    const k = style ? style.factor : 1;
    // One kill per attack and enemy: health and shields x attacks a second (x enemies hit, against the crowd).
    const rate = style ? style.rate : Math.max(0, Number(r.fireRate) || 0);
    const capOne = hp > 0 && rate > 0 ? hp * rate : Infinity;
    const rawSingle = ev.dps * k * rc.single;
    let single = Math.min(rawSingle, capOne), many = Math.min(ev.dps * k * rc.crowd, capOne * rc.targets);
    const lines = rc.lines.slice();
    // Reloads (guns, direct hits; the status fight counts its own): the kill takes its reloads, the crowd fight the
    // magazine's share of the time.
    let reloadText = '';
    if (!melee && !bench.status) {
      const rl = P.reloadFactors(r, hp > 0 && single > 0 ? hp / single : null);
      if (rl && (rl.single < 1 || rl.crowd < 1)) { single *= rl.single; many *= rl.crowd; reloadText = rl.text; }
    }
    // The melee Incarnon form's extra attacks (rapiers, fields, shards), counted like the weapon's own hits.
    let extraText = '';
    if (melee && style && (x.formHits || []).length) {
      const hitsPerSec = (Number(r.fireRate) || 0) * (Number(r.strikeFactor) || 1) * (style.hitsFactor || 1);
      const perBase = ev.dps / Math.max(1e-9, (Number(r.fireRate) || 0) * (Number(r.strikeFactor) || 1) * (Number(w.totalDamage) || 1));
      const fx = P.formExtras(x.formHits, { totalDamage: Number(w.totalDamage) || 0, perBase, hitsPerSec, heavyPerSec: style.heavyPerSec, heavySlamPerSec: style.heavySlamPerSec,
        killsPerSec: hp > 0 ? many / hp : 0, crowd });
      if (fx.lines.length) { single += fx.single; many += fx.crowd; extraText = 'Incarnon form attacks: ' + fx.lines.join('; '); }
    }
    // What the fitted mods and the arcane do to the enemies round the one hit (Secondary Irradiate's share of the hit;
    // statuses spread by Melee Influence and Shivering Contagion; Primary Debilitate's extra statuses).
    const fittedTexts = [].concat(b.mods || [], [b.exilus, b.arcane]).filter(s => s && s.mod && Array.isArray(s.mod.levelStats)).map(s => {
      const lv = s.mod.levelStats[Math.max(0, Math.min(s.mod.levelStats.length - 1, Number(s.rank) || 0))] || { stats: [] };
      return { name: s.mod.name, text: (lv.stats || []).join(' ') };
    });
    const spreadFx = P.spreading ? P.spreading(fittedTexts, r, { crowd, single, capOne, bane: melee ? PantheonWeapon.baneFor(r.factions, t.faction) : 1 }) : null;
    if (spreadFx) {
      // (Debilitate's extra statuses land on the target itself; the rest is on the enemies round it.)
      single += spreadFx.singleAdd || 0;
      many += (spreadFx.singleAdd || 0) + spreadFx.crowdAdd;
      lines.push(...spreadFx.lines);
      if (Object.keys(spreadFx.forced).length) {
        const forcedProcs = Object.assign({}, r.forcedProcs);
        for (const [type, n] of Object.entries(spreadFx.forced)) forcedProcs[type] = (forcedProcs[type] || 0) + n;
        r = Object.assign({}, r, { forcedProcs });
      }
    }
    const singleDps = single, crowdDps = many;
    // Statuses: a stance combo's hits (and its forced knockdowns), Flashing Bleed's Slash on Impact statuses.
    if ((style && style.hitsFactor && style.hitsFactor !== 1) || x.slashOnImpact > 0) {
      r = Object.assign({}, r, { strikeFactor: (Number(r.strikeFactor) || 1) * (style && style.hitsFactor ? style.hitsFactor : 1) });
      if (x.slashOnImpact > 0) {
        const wts = r.statusWeights || {}, tot = Object.values(wts).reduce((s, v) => s + (v > 0 ? v : 0), 0);
        const imp = tot > 0 ? (wts.Impact || 0) / tot * Math.min(1, Math.max(0, Number(r.statusChance) || 0)) : 0;
        if (imp > 0) r.forcedProcs = Object.assign({}, r.forcedProcs, { Slash: ((r.forcedProcs || {}).Slash || 0) + imp * x.slashOnImpact });
      }
    }
    const stanceCc = style && x.stance && style.stance ? P.stanceCcPerSecond(x.stance.combo, r.fireRate) : 0;
    // Where the numbers come from (E2, s36): the reach's own basis, the attack table and its corrections, the settings.
    const src = P.reachSources(rc.basis, { crowd });
    if (spreadFx) src.push(...spreadFx.sources);
    if (r.attacks) src.push({ kind: 'wiki', what: 'damage per attack (the attack table)', page: 'Module:Weapons/data' });
    const fixes = wiki.corrections && wiki.corrections.weapons ? wiki.corrections.weapons[w.uniqueName] : null;
    for (const p of r.attacks || []) {
      const fx = fixes && fixes.attacks ? fixes.attacks[p.name] : null;
      if (fx && fx.set) src.push({ kind: 'rule', what: (fixes.name || w.name) + ', ' + p.name + ': ' + Object.entries(fx.set).map(([k2, v]) => k2 + ' ' + v).join(', ') + ' (the table corrected from the page, corrections.json)',
        page: String(fx.source || fixes.name || w.name).replace(/^WARFRAME Wiki,\s*/, '').split(/[:(]/)[0].trim() });
    }
    if (!melee && hsShare > 0) src.push({ kind: 'judgement', what: 'headshots ' + Math.round(hsShare * 100) + '% of hits (your setting)' });
    if (reloadText) src.push({ kind: 'export', what: 'magazine and reload time' });
    if (melee) {
      src.push({ kind: 'judgement', what: 'combo ×' + (Number(f.comboMultiplier) || 1) + ' held all fight (your setting)' });
      if (style && style.stance) src.push({ kind: 'wiki', what: 'stance combo ' + style.stance, page: 'Module:Stances/data' },
        { kind: 'judgement', what: 'the stance\'s best combo looped all fight (the wiki times combos within a few tenths of a second)' });
      if (style && style.style === 'slam') src.push({ kind: 'judgement', what: 'a slam every ' + (Number(f.slamSeconds) || 1) + ' s (your setting; slam times are not in the data)' });
      if (style && style.style === 'heavySlam') src.push({ kind: 'judgement', what: 'the swings between heavy slams keep a swing\'s reach' });
    }
    const reach = { singleDps, crowdDps, share: crowd.size > 1 ? Number(crowd.share) || 0 : 0, size: crowd.size, targets: rc.targets, lines: lines.concat(extraText ? [extraText] : []),
      style: [style && style.text ? style.text : '', reloadText].filter(Boolean).join('; '), hitsFactor: style ? style.hitsFactor : 1, stanceCc,
      pointsPerHit: style && style.stance && style.hitsFactor > 0 ? style.dmgFactor / style.hitsFactor : 1 };   // (combo points: the stance's multiplier)
    const hitsPerSecond = (Number(r.fireRate) || 0) * (Number(r.multishot) || 1) * (Number(r.strikeFactor) || 1);
    return Object.assign({}, ev, { result: r, dps: P.blendReach(singleDps, crowdDps, reach.share), capped: rawSingle > capOne, reach, sources: P.mergeSources(src),
      hitsToKill: hp > 0 && singleDps > 0 ? Math.max(1, hitsPerSecond * hp / singleDps) : 1 });
  };
  return b0 => {
    // The build is worked out on this record (with the perks, when it carries them).
    const b = plannerWithThermodynamic(b0.weapon === w ? b0 : Object.assign({}, b0, { weapon: w }));
    let ev = null;
    // Galvanized mods and Condition Overload add damage per status type on the target: with "counted from the build",
    // the build's own statuses (worked out first from the plain numbers, which they do not change) say how many types,
    // plus the ones your Warframe's abilities and companion apply when that is ticked.
    if (f.statusTypesFrom !== 'fixed' && plannerHasPerStatus(b)) {
      const plain = tools.evaluate(b, null);
      const st = plain && plain.result ? PantheonPlanner.statusTypesOn(plain.result, f.outsideOn ? f.outsideStatuses : []) : null;
      if (st) {
        ev = tools.evaluate(Object.assign({}, b, { conditions: Object.assign({}, b.conditions, { statusTypes: st.count }) }), bench);
        if (ev) ev = Object.assign({}, ev, { statusTypes: st });
      }
    }
    if (!ev) ev = tools.evaluate(b, bench);
    return withReach(b, ev);
  };
}

// Arcane Thermodynamic by its name, from the game data (null when the data has none).
const plannerThermodynamic = () => buildForgeIndex().arcanes.find(a => a.name === 'Arcane Thermodynamic') || null;
// (2026-12-26) The build with Arcane Thermodynamic on the Warframe, at its top rank with all its stacks, when "Count
// Arcane Thermodynamic" is ticked: its Heat and Cold count in the hit, in the statuses and in what Melee Influence
// spreads. A build that already carries it (one started from a saved build) keeps its own.
const plannerWithThermodynamic = b => (planner.scoring.fight.thermodynamic ? PantheonPlanner.withFrameArcane(b, plannerThermodynamic()) : b);

// Whether a build carries a mod that adds damage per status type (Galvanized Aptitude, Savvy, Diffusion, Shot;
// Condition Overload), by DE's own text; remembered per mod and rank.
const plannerPerStatus = new Map();
function plannerHasPerStatus(b) {
  // An Incarnon perk that adds damage per status type (Fatal Affliction, Carnage Reign...) counts too.
  if (b.extraSum && Number(b.extraSum.damagePerStatusType) > 0) return true;
  for (const s of [].concat(b.mods || [], [b.exilus])) {
    if (!s || !s.mod) continue;
    const k = (s.mod.uniqueName || s.mod.name) + '@' + s.rank;
    if (!plannerPerStatus.has(k)) {
      let yes = false;
      try { const fx = PantheonWeapon.modEffects(s.mod, s.rank); yes = fx.always.concat(...fx.conditional.map(c => c.effects)).some(e => e.stat === 'damagePerStatusType'); } catch (e) { yes = false; }
      plannerPerStatus.set(k, yes);
    }
    if (plannerPerStatus.get(k)) return true;
  }
  return false;
}

// One weapon's search: its candidates, capacity, the target, the fight conditions. opts.start: a starting engine build
// (the player's config), with opts.prefer the slots to keep if possible; its slots set Free must already be emptied.
function plannerSearchOne(idx, w, ownedOnly, opts) {
  const P = PantheonPlanner;
  const c = plannerCandidates(idx, w, ownedOnly), cap = plannerRoom(w);
  // The bonus element: a config's own stays; otherwise an owned one (only what I own) or the search's choice.
  const val = opts.start && opts.start.valence ? {} : plannerValence(w, ownedOnly);
  const build = opts.start ? Object.assign({}, opts.start, { mods: opts.start.mods.slice(), valence: opts.start.valence || val.fixed || null, conditions: Object.assign({}, opts.start.conditions || {}, planner.scoring.fight) })
    : { weapon: w, mods: new Array(8).fill(null), exilus: null, arcane: null, valence: val.fixed || null, frameArcanes: [], modSets: idx.modSets, conditions: Object.assign({}, planner.scoring.fight) };
  // (Plan 29 step 4, s53) A candidate this weapon can never set off by itself has its triggered part left out of
  // every build the search tries, so it is not picked for a bonus it cannot give.
  try { if (typeof needsNeverMet === 'function') build.unmet = needsNeverMet(w, [].concat(c.mods || [], c.exilus || [], c.arcanes || [], build.mods || [], [build.exilus, build.arcane])); } catch (e) { /* counted as before */ }
  const r = P.searchWeapon(Object.assign({
    build, mods: c.mods, exilus: c.exilus, arcanes: c.arcanes, valences: val.choices, perkTiers: plannerPerkTiers(w, ownedOnly),
    evaluate: plannerEvaluator(w, opts.status, ownedOnly), measure: ev => P.weaponMeasures(ev, planner.scoring),
    room: cap.room, conflicts: list => PantheonWeapon.modConflicts(list), profile: planner.profile, refs: opts.refs, doublings: planner.scoring.doublings,
    changeCost: planner.scoring.changeCost != null ? planner.scoring.changeCost : 0.5
  }, opts));
  for (const x of r.results) { x.weapon = w; x.forma = cap.forma(x.build); x.polFrom = cap.from; x.ownedOnly = ownedOnly; }
  return r;
}

// One build worked out as it stands (an edited suggestion, or your config as it is): its measures, scores, fits,
// capacity left, Forma and what the game would not allow.
function plannerScore(r, bests) {
  const P = PantheonPlanner, ev = plannerEvaluator(r.weapon, null, r.ownedOnly)(r.build);
  r.measures = ev ? P.weaponMeasures(ev, planner.scoring) : {};
  Object.assign(r, P.rate(r.measures, bests, planner.profile, planner.scoring.doublings));
  const cap = plannerRoom(r.weapon);
  r.room = cap.room(r.build); r.forma = cap.forma(r.build); r.polFrom = cap.from;
  r.conflicts = PantheonWeapon.modConflicts([].concat(r.build.mods, [r.build.exilus]).filter(Boolean).map(s => s.mod));
  plannerDiff(r);
  return r;
}

// What a build changes from your config (when the plan starts from one on this weapon), slot by slot: swaps, slots
// filled and ranks changed.
function plannerDiff(r) {
  const st = planner.start && planner.start.build.weapon.uniqueName === r.weapon.uniqueName && !r.asIs ? planner.start.build : null;
  if (!st) return r;
  const id = s => (s && s.mod ? (s.mod.uniqueName || s.mod.name) + '@' + s.rank : '');
  r.changes = [];
  r.build.mods.forEach((s, i) => { if (id(s) !== id(st.mods[i])) r.changes.push({ where: 'slot ' + (i + 1), from: st.mods[i], to: s }); });
  if (id(r.build.exilus) !== id(st.exilus)) r.changes.push({ where: 'Exilus', from: st.exilus, to: r.build.exilus });
  if (id(r.build.arcane) !== id(st.arcane)) r.changes.push({ where: 'arcane', from: st.arcane, to: r.build.arcane });
  if (plannerValenceText(r.build.valence) !== plannerValenceText(st.valence)) r.changes.push({ where: 'bonus element', fromText: plannerValenceText(st.valence) || 'none', toText: plannerValenceText(r.build.valence) || 'none' });
  return r;
}

// The configs a weapon can start from: your own configs on it, and the builds saved in Hephaestus for it.
function plannerConfigs(idx, w) {
  if (!w || typeof omoikaneBuildList !== 'function') return [];
  return omoikaneBuildList(idx).filter(e => e.weapon.uniqueName === w.uniqueName);
}
function plannerStartFrom(idx, entry) {
  const saved = entry.saved || omoikaneEquippedSaved(idx, entry);
  const build = ledgerEngineBuild(idx, entry.weapon, saved);
  const locks = { mods: build.mods.map(s => (!s ? 'free' : s.mod && !s.mod.uniqueName ? 'keep' : 'prefer')), exilus: build.exilus ? 'prefer' : 'free', arcane: build.arcane ? 'prefer' : 'free' };
  // A riven has no game id of its own here: it is kept (Pantheon does not suggest rivens).
  (saved.mods || []).forEach((m, i) => { if (m && /\/Randomized\//.test(m.id)) locks.mods[i] = 'keep'; });
  return { key: entry.key, label: entry.label, saved, build, locks };
}

// The run, in three passes, in chunks so the page stays usable:
//   1. the bests (what 10 means): on every weapon of the slot, each measurable spoke searched on its own, with every
//      mod at its top rank (the game) and on your own weapons with your own mods (the account). They do not depend on
//      the profile, so they are kept (this browser) until the game data, the target or the scoring changes;
//   2. a quick search for the profile on every weapon that may be suggested (all of them, or yours), to choose the
//      best five (skipped when a weapon is held fixed);
//   3. a wider search on those.
// With "Count status effects" (the status fight is some 50 times slower than direct hits), passes 1 and 2 run on
// direct hits, the damage best is worked out again with the status fight on the 25 weapons strongest on direct hits
// and on your own, and the wide search runs with the status fight at a narrower width.
function plannerRun() {
  const P = PantheonPlanner, idx = buildForgeIndex();
  if (!wiki || !wiki.enemies || !wiki.enemies[planner.target]) { planner.message = 'The enemy table does not list ' + planner.target + '.'; plannerRedraw(); return; }
  // Every weapon of the slot a Warframe can carry (the bests: what 10 means in the whole game). Suggestions come from
  // those the account may use (mastery rank) unless one is held fixed.
  const all = idx.weapons.filter(w => w.productCategory === planner.slot && !w.claws && P.forWarframes(w));
  const mine = new Set(account && account.arsenal ? account.arsenal.map(forgeRecordId) : []);
  // (A held exalted weapon is not one of `all`: it is searched and scored against the slot's bests, and never raises them.)
  const heldW = planner.weaponId ? plannerWeaponById(idx, planner.weaponId) : null;
  const anchored = planner.weaponId ? (heldW ? [heldW] : []) : null;
  const key = plannerKey(), gkey = plannerKey(true);
  const cached = planner.bests[key] || plannerCacheGet('bests', key);
  // The game's side alone, kept under its own key: { game (the bests), statusGame (the best damage with status effects) }.
  const gameKept = cached ? null : plannerCacheGet('bestsGame', gkey);
  const spokes = Object.entries(planner.scoring.measures).filter(([, m]) => m.on !== false).map(([, m]) => m.spoke);
  const found = { game: [], account: [] }, plainDamage = [], withStatus = !!planner.scoring.fight.status;
  let statusFound = null;
  const jobs = [];
  if (!cached) {
    if (!gameKept) for (const w of all) for (const s of spokes) jobs.push({ kind: 'best', w, s, ownedOnly: false });
    if (account) for (const w of all.filter(w => mine.has(w.uniqueName))) for (const s of spokes) jobs.push({ kind: 'best', w, s, ownedOnly: true });
  }
  let bests = cached, pass2 = [], wideList = null;
  // Starting from your config (a held weapon only): its Free slots emptied, Keep slots held, Prefer slots swappable.
  const st = planner.start && anchored && planner.start.build.weapon.uniqueName === anchored[0].uniqueName ? planner.start : null;
  const startOpts = w => {
    if (!st || st.build.weapon.uniqueName !== w.uniqueName) return {};
    const b = Object.assign({}, st.build, { mods: st.build.mods.map((m, i) => (st.locks.mods[i] === 'free' ? null : m)),
      exilus: st.locks.exilus === 'free' ? null : st.build.exilus, arcane: st.locks.arcane === 'free' ? null : st.build.arcane });
    return { start: b, prefer: { mods: st.locks.mods.map((l, i) => (l === 'prefer' ? i : -1)).filter(i => i >= 0), exilus: st.locks.exilus === 'prefer', arcane: st.locks.arcane === 'prefer' } };
  };
  const results = [];
  let ranked = null, sens = null;
  planner.results = null; planner.sens = null; planner.why = {}; planner.message = '';
  const show = (phase, done, total) => {
    planner.running = { phase, done, total };
    const bar = document.getElementById('planner-progress');
    if (bar) bar.textContent = 'Working: ' + phase + ', ' + done + ' of ' + total + '…';
  };
  let done = 0, total = jobs.length, phase = 'finding the best in the game and on your account';
  const step = () => {
    const t0 = Date.now();
    while (jobs.length && Date.now() - t0 < WORK_SLICE_MS) {
      const j = jobs.shift();
      try {
        if (j.kind === 'best') {
          const r = plannerSearchOne(idx, j.w, j.ownedOnly, { beam: 1, keep: 1, shortlist: 14, objective: P.spokeObjective(j.s), status: false });
          if (r.results[0]) {
            (j.ownedOnly ? found.account : found.game).push(r.results[0].measures);
            if (j.s === 'weaponPower' && !j.ownedOnly && r.results[0].measures.weaponPower) plainDamage.push({ w: j.w, v: r.results[0].measures.weaponPower.value });
          }
        } else if (j.kind === 'bestStatus') {
          const r = plannerSearchOne(idx, j.w, j.ownedOnly, { beam: 1, keep: 1, shortlist: 14, objective: P.spokeObjective('weaponPower'), status: true });
          const v = r.results[0] && r.results[0].measures.weaponPower ? r.results[0].measures.weaponPower.value : 0;
          if (v > (statusFound[j.ownedOnly ? 'account' : 'game'] || 0)) statusFound[j.ownedOnly ? 'account' : 'game'] = v;
        } else if (j.kind === 'sens') {
          // One guess moved: the profile and scoring are swapped in while the tested builds are worked out (the
          // evaluators read them when made), then put back.
          const v = j.v, keepProfile = planner.profile, keepScoring = planner.scoring;
          try {
            planner.profile = v.profile; planner.scoring = v.scoring;
            for (const r of sens.tested) {
              const ev = plannerEvaluator(r.weapon, null, r.ownedOnly)(Object.assign({}, r.build, { conditions: Object.assign({}, r.build.conditions, v.scoring.fight) }));
              const rt = P.rate(ev ? P.weaponMeasures(ev, v.scoring) : {}, bests, v.profile, v.scoring.doublings);
              (r.sens || (r.sens = {}))[v.id + ':' + v.dir] = { fitGame: { ok: rt.fitGame.ok, fit: rt.fitGame.fit }, fitAccount: { ok: rt.fitAccount.ok, fit: rt.fitAccount.fit } };
            }
          } finally { planner.profile = keepProfile; planner.scoring = keepScoring; }
        } else if (j.kind === 'pick') {
          const r = plannerSearchOne(idx, j.w, planner.owned, { beam: 1, keep: 1, shortlist: 14, refs: bests.plain ? bests.plain.game : bests.game, anchors: { mods: planner.anchorMods, arcane: planner.anchorArcane }, status: false });
          if (r.results[0]) pass2.push(r.results[0]);
        } else {
          results.push(...plannerSearchOne(idx, j.w, planner.owned, Object.assign({ beam: withStatus ? 3 : 5, shortlist: withStatus ? 30 : 60, keep: anchored ? 5 : 2, refs: bests.game, anchors: { mods: planner.anchorMods, arcane: planner.anchorArcane } }, startOpts(j.w))).results);
        }
      } catch (e) { /* a weapon the maths cannot work out is skipped */ }
      done++;
    }
    show(phase, done, total);
    if (jobs.length) { setTimeout(step, 0); return; }
    if (!bests && withStatus && !statusFound) {
      statusFound = {};
      if (gameKept && gameKept.statusGame) statusFound.game = gameKept.statusGame;
      plainDamage.sort((a, b) => b.v - a.v);
      if (!(gameKept && gameKept.statusGame)) for (const x of plainDamage.slice(0, 25)) jobs.push({ kind: 'bestStatus', w: x.w, ownedOnly: false });
      if (account) for (const w of all.filter(w => mine.has(w.uniqueName))) jobs.push({ kind: 'bestStatus', w, ownedOnly: true });
      done = 0; total = jobs.length; phase = 'finding the best damage with status effects';
      setTimeout(step, 0); return;
    }
    if (!bests) {
      bests = { game: gameKept ? Object.assign({}, gameKept.game) : P.bests(found.game), account: P.bests(found.account) };
      if (!gameKept) plannerCacheSet('bestsGame', gkey, { game: Object.assign({}, bests.game), statusGame: statusFound && statusFound.game ? statusFound.game : null }, 12);
      // With status effects: the damage bests are the status fight's; the direct-hit ones are kept to choose weapons.
      if (statusFound) {
        bests.plain = { game: Object.assign({}, bests.game), account: Object.assign({}, bests.account) };
        if (statusFound.game) bests.game.weaponPower = Math.max(statusFound.game, statusFound.account || 0);
        if (statusFound.account) bests.account.weaponPower = statusFound.account;
      }
      planner.bests[key] = bests;
      plannerCacheSet('bests', key, bests, 8);
    }
    if (!wideList) {
      if (anchored) wideList = anchored;
      else if (!pass2.length && !phase.startsWith('choosing')) {
        const pool = all.filter(w => (!planner.owned || mine.has(w.uniqueName)) && plannerMayUse(w));
        for (const w of pool) jobs.push({ kind: 'pick', w });
        done = 0; total = jobs.length; phase = 'choosing the weapons that fit your profile';
        setTimeout(step, 0); return;
      } else {
        const pr = bests.plain ? bests.plain.game : bests.game;
        pass2.sort((a, b) => P.objective(b.measures, planner.profile, pr, planner.scoring.doublings) - P.objective(a.measures, planner.profile, pr, planner.scoring.doublings));
        wideList = pass2.slice(0, 5).map(r => r.weapon);
      }
      for (const w of wideList) jobs.push({ kind: 'wide', w });
      done = 0; total = jobs.length; phase = anchored ? 'searching ' + anchored[0].name : 'searching the best five widely';
      setTimeout(step, 0); return;
    }
    // A wider search can beat a best from the quick pass: the best found is raised to it (and kept).
    let raised = false;
    for (const r of results) for (const s of P.SPOKES) {
      if (r.weapon.exalted) continue;
      const v = r.measures[s] && r.measures[s].value, side = r.ownedOnly ? 'account' : 'game';
      if (v > (bests[side][s] || 0)) { bests[side][s] = v; raised = true; }
      if (r.ownedOnly && v > (bests.game[s] || 0)) { bests.game[s] = v; raised = true; }
    }
    if (raised) { planner.bests[key] = bests; plannerCacheSet('bests', key, bests, 8); }
    if (!ranked) {
      for (const r of results) { Object.assign(r, P.rate(r.measures, bests, planner.profile, planner.scoring.doublings)); plannerDiff(r); }
      const by = r => (planner.rankBy === 'account' ? r.fitAccount : r.fitGame);
      results.sort((a, b) => (by(b).ok - by(a).ok) || by(b).fit - by(a).fit);
      // One suggestion per weapon and set of numbers: two builds that differ only in a mod that changes nothing counted
      // are the same suggestion.
      const sameAs = new Set();
      const distinct = results.filter(r => {
        const k = r.weapon.uniqueName + '|' + PantheonPlanner.SPOKES.map(s => (r.measures[s] ? r.measures[s].value.toPrecision(6) : '-')).join(',');
        if (sameAs.has(k)) return false;
        sameAs.add(k); return true;
      });
      // Variety (F1, s36): at most two builds of a weapon in the list (a held weapon: its own, any number), and a build
      // one mod away from one shown folded under it.
      ranked = P.foldVariety(distinct, { perWeapon: anchored ? 8 : 2, top: 8 });
      // Sensitivity (E1, s36): the top few worked out again with each guessed setting at half and at double, against
      // the same bests (no new search); whether their order holds is shown on each card.
      const sv = P.sensitivityVariants(planner.profile, planner.scoring, { melee: planner.slot === 'Melee' });
      sens = { tested: ranked.slice(0, PLANNER_SENS_TOP), variants: sv.variants.map(v => ({ id: v.id, dir: v.dir, text: v.text, plain: v.plain })), skipped: sv.skipped };
      if (sens.tested.length > 1) for (const v of sv.variants) jobs.push({ kind: 'sens', v });
      if (jobs.length) { done = 0; total = jobs.length; phase = 'checking how steady the top ' + sens.tested.length + ' are'; setTimeout(step, 0); return; }
    }
    planner.results = ranked;
    planner.sens = sens;
    // Your config as it is, first, to compare the suggestions with.
    if (st) planner.results.unshift(plannerScore({ weapon: anchored[0], build: st.build, asIs: true, ownedOnly: true, changes: [] }, bests));
    planner.bestsShown = bests;
    planner.running = null;
    plannerRedraw();
  };
  show(phase, 0, total);
  plannerRedraw();
  setTimeout(step, 0);
}

function plannerWhy(idx, r) {
  const tools = ledgerTools(r.weapon), bench = plannerBench();
  const enemy = wiki.enemies[planner.target];
  try {
    // The same measure as the suggestion's own (status types from the build, one kill per shot).
    const evaluate = plannerEvaluator(r.weapon, null, r.ownedOnly);
    return PantheonOmoikane.interplay(r.build, b => evaluate(b) || { dps: 0 }, {
      effectsOf: s => PantheonWeapon.modEffects(s.mod, s.rank),
      target: enemy ? { name: planner.target, faction: PantheonWeapon.scaleEnemy(enemy, planner.level, planner.steelPath).faction } : null,
      damageTypes: wiki.damage, typeMultiplier: PantheonWeapon.typeMultiplier, baneFor: PantheonWeapon.baneFor,
      statusCounted: !!bench.status
    });
  } catch (e) { return { findings: [{ level: 'info', title: 'Not worked out', why: String(e && e.message ? e.message : e) }], pairs: [] }; }
}

// Editing a build by hand: every slot takes any mod that fits the weapon, at any rank, whatever the planner thinks
// of it; the build is worked out again at once. A riven stays as it is.
function plannerEditor(idx, r, i) {
  const W = PantheonWeapon, w = r.weapon, top = m => PantheonOmoikane.topRank(m);
  const refused = m => !!(w.exalted && typeof PantheonAbilities !== 'undefined' && PantheonAbilities.exaltedRefuses && PantheonAbilities.exaltedRefuses(w.name, m));
  const fitting = idx.mods.filter(m => m.type !== 'STANCE' && m.type !== 'AURA' && W.modFits(m, w) && !refused(m)).sort((a, b) => a.name.localeCompare(b.name));
  const arcs = idx.arcanes.filter(a => W.arcaneFits(a, w) && !refused(a));
  const redo = () => { r.states = null; plannerScore(r, planner.bestsShown); r.edited = true; delete planner.why[i]; plannerRedraw(); };
  const slot = (label, cur, list, set) => {
    if (cur && cur.mod && !cur.mod.uniqueName) return el('div', {}, label + ': ' + (cur.mod.name || 'Riven') + ' (kept)');
    const sel = el('select', { class: 'field', 'aria-label': label }, el('option', { value: '' }, '(empty)'), ...list.map(m => el('option', { value: m.uniqueName }, m.name)));
    sel.value = cur ? cur.mod.uniqueName : '';
    const rank = el('input', { class: 'field', type: 'number', min: '0', max: String(cur ? top(cur.mod) : 10), value: String(cur ? cur.rank : 0), style: 'width:4em', 'aria-label': label + ' rank' });
    sel.addEventListener('change', () => { const m = list.find(x => x.uniqueName === sel.value); set(m ? { mod: m, rank: cur && cur.mod === m ? cur.rank : (planner.owned ? (plannerOwnedRank(m.uniqueName) || 0) : top(m)) } : null); redo(); });
    rank.addEventListener('change', () => { if (cur) { set({ mod: cur.mod, rank: Math.max(0, Math.min(top(cur.mod), Math.round(Number(rank.value) || 0))) }); redo(); } });
    return el('div', {}, label + ' ', sel, ' rank ', rank);
  };
  const b = r.build;
  // A Kuva/Tenet/Coda weapon's bonus element and percent (25-60).
  let bonus = '';
  if (PantheonPlanner.takesValence(w)) {
    const eSel = el('select', { class: 'field', 'aria-label': 'Bonus element' }, el('option', { value: '' }, '(none)'), ...PantheonPlanner.VALENCE_ELEMENTS.map(e => el('option', { value: e }, e)));
    eSel.value = b.valence && b.valence.element ? b.valence.element : '';
    const pc = el('input', { class: 'field', type: 'number', min: '25', max: '60', step: '0.1', value: String(b.valence && b.valence.percent ? b.valence.percent : PantheonPlanner.VALENCE_MAX), style: 'width:5em', 'aria-label': 'Bonus element percent' });
    const set = () => { b.valence = eSel.value ? { element: eSel.value, percent: Math.max(25, Math.min(60, Number(pc.value) || PantheonPlanner.VALENCE_MAX)) } : null; redo(); };
    eSel.addEventListener('change', set); pc.addEventListener('change', set);
    bonus = el('div', {}, 'Bonus element ', eSel, ' ', pc, '%');
  }
  // Incarnon evolutions: one perk per tier (when the adapter is counted for this weapon).
  const perkRows = plannerPerkTiers(w, r.ownedOnly).map((choices, ti) => {
    const sel = el('select', { class: 'field', 'aria-label': 'Evolution ' + (ti + 2) }, el('option', { value: '' }, '(any)'), ...choices.map(c => el('option', { value: c.id, title: PantheonIncarnon.perkText(c) }, c.name)));
    sel.value = b.perks && b.perks[ti] ? b.perks[ti].id : '';
    sel.addEventListener('change', () => { b.perks = (b.perks || []).slice(); b.perks[ti] = choices.find(c => c.id === sel.value) || null; redo(); });
    return el('div', {}, 'Evolution ' + (ti + 2) + ' ', sel);
  });
  return el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:4px;margin:6px 0' },
    ...b.mods.map((s, j) => slot('Slot ' + (j + 1), s, fitting, v => { b.mods = b.mods.slice(); b.mods[j] = v; })),
    slot('Exilus', b.exilus, fitting.filter(m => m.isUtility), v => { b.exilus = v; }),
    slot('Arcane', b.arcane, arcs, v => { b.arcane = v; }), bonus, ...perkRows);
}

// Saving a build to Hephaestus (its saved builds), as Hephaestus saves one: from your config, its polarities, stance
// and riven are kept.
async function plannerSave(r) {
  const st = planner.start && planner.start.build.weapon.uniqueName === r.weapon.uniqueName ? planner.start.saved : null;
  const b = r.build, slotOf = s => (s && s.mod && s.mod.uniqueName ? { id: s.mod.uniqueName, rank: s.rank } : null);
  const mods = b.mods.map((s, i) => (s && s.mod && !s.mod.uniqueName && st && st.mods && st.mods[i] ? st.mods[i] : slotOf(s)));
  const saved = {
    id: newBuildId(), name: (r.weapon.name + ' (planner' + (r.asIs ? ', your config' : '') + ')').slice(0, 60), notes: 'Made in Omoikane\'s build planner against ' + planner.target + ' level ' + planner.level + (planner.steelPath ? ', Steel Path' : '') + '.' + ((r.build.perks || []).filter(Boolean).length ? ' Incarnon evolutions: ' + r.build.perks.filter(Boolean).map(x => 'EVO' + x.tier + ' ' + x.name).join(', ') + '.' : ''),
    weapon: r.weapon.uniqueName, mods, valence: b.valence && b.valence.element ? { element: b.valence.element, percent: b.valence.percent } : st && st.valence ? st.valence : { element: '', percent: 0 },
    exilus: slotOf(b.exilus), arcane: slotOf(b.arcane), stance: st ? st.stance : null, aura: null, framePassive: '', framePassiveActive: 0,
    polarities: st && st.polarities ? st.polarities : { mods: new Array(8).fill(''), exilus: '', stance: '' },
    frameArcanes: PantheonPlanner.savedFrameArcanes(plannerWithThermodynamic(r.build)), perks: (r.build.perks || []).slice(0, 6).map(x => (x && x.id) || null), riven: st && mods.some(m => m && /\/Randomized\//.test(m.id)) ? st.riven : null,
    conditions: Object.assign({ comboMultiplier: 1, setPieces: {} }, planner.scoring.fight), target: { name: planner.target, level: planner.level, steelPath: planner.steelPath, strip: plannerStrip() }
  };
  try { await postJson('/api/builds/save', saved); if (typeof forgeBuilds !== 'undefined') forgeBuilds = null; planner.message = 'Saved in Hephaestus as "' + saved.name + '".'; }
  catch (e) { planner.message = 'Not saved: ' + e.message; }
  plannerRedraw();
}

function plannerMissingGoals(r) {
  const miss = PantheonPlanner.missing(r.build, plannerOwnedRank).filter(m => m.have == null);
  const ownsWeapon = account && account.arsenal && !!forgeOwnedFor(r.weapon);
  const items = (ownsWeapon ? [] : [r.weapon]).concat(miss.map(m => m.mod));
  return items;
}

// Sensitivity (E1, s36) as the cards show it: the tested suggestions in their current order (by the ranking chosen),
// each guess's re-scored fits, and per card whether it stays in place. Edited builds are left out (their numbers
// changed). Returns { steady, cards: Map(result -> { steady, flips }), checks, skipped, n } or null.
function plannerSensView() {
  const s = planner.sens;
  if (!s || !planner.results) return null;
  const by = planner.rankBy === 'account' ? 'fitAccount' : 'fitGame';
  const tested = planner.results.filter(r => !r.asIs && !r.edited && r.sens && s.tested.includes(r));
  const keys = s.variants.map(v => v.id + ':' + v.dir).filter(k => tested.every(r => r.sens[k]));
  const out = PantheonPlanner.sensitivity(tested.map(r => r[by]), keys.map(k => {
    const v = s.variants.find(x => x.id + ':' + x.dir === k);
    return { id: v.id, dir: v.dir, text: v.text, plain: v.plain, fits: tested.map(r => r.sens[k][by]) };
  }));
  const cards = new Map();
  tested.forEach((r, i) => cards.set(r, Object.assign({ rank: i + 1 }, out.cards[i])));
  return { steady: out.steady, cards, checks: keys.length, skipped: s.skipped || [], n: tested.length };
}
// Plain words on the cards (owner, s36: written for players; docs/developer/writing-guide.md). The detail stays in
// each card's "How we worked it out".
const plannerScoreText = x => String(Math.round(x * 10) / 10) + ' / 10';
const PLANNER_PLAIN_SPOKE = { weaponPower: 'Damage', crowdControl: 'Crowd control', survival: 'Survival', abilityDamage: 'Ability damage', support: 'Support', utility: 'Utility' };
const PLANNER_PLAIN_SOURCE = { export: 'From the game files (DE)', wiki: 'From the wiki', rule: 'Read from wiki pages by hand', judgement: 'Estimates' };
// A card's steadiness line (E1): a solid pick, or a close call and what would change it.
function plannerSensLine(r, view) {
  if (r.asIs || !view) return '';
  if (r.edited) return el('p', { class: 'dim' }, 'You changed this build, so it was not checked against other mission styles.');
  const c = view.cards.get(r);
  if (!c || view.n < 2 || !view.checks || !planner.sens.tested.includes(r)) return '';
  if (c.steady) return el('p', {}, el('b', {}, '✓ Solid pick: '), 'stays #' + c.rank + ' even if your missions play out differently.');
  const f = c.flips[0], when = f.plain || 'with ' + f.text;
  return el('p', {}, el('b', {}, '⚠ Close call: '), (f.to > f.from ? 'drops to #' : 'moves up to #') + f.to + ' ' + when + '.' + (c.flips.length > 1 ? ' (' + (c.flips.length - 1) + ' more like this under "How we worked it out".)' : ''));
}
// Where a card's numbers come from (E2): a plain line on the card, the full list for "How we worked it out".
function plannerSourcesOf(r) {
  const P = PantheonPlanner;
  return P.sourcesByKind(P.mergeSources(...P.SPOKES.map(s => (r.measures && r.measures[s] && r.measures[s].sources) || [])));
}
function plannerSourcesLine(r) {
  const g = plannerSourcesOf(r), n = g.judgement.length;
  if (!g.export.length && !g.wiki.length && !n) return '';
  return el('p', { class: 'dim' }, 'Based on the game files and the wiki.' + (n ? ' ' + n + ' number' + PantheonFormat.word(n, ' is an estimate', 's are estimates') + ' (listed under "How we worked it out").' : ''));
}
function plannerSourcesList(r) {
  const P = PantheonPlanner, g = plannerSourcesOf(r);
  const item = s => s.what + (s.page ? ' (' + s.page + ')' : '');
  return el('ul', {}, ...P.SOURCE_KINDS.filter(k => g[k].length).map(k => el('li', {}, el('b', {}, (k === 'judgement' ? '⚑ ' : '') + PLANNER_PLAIN_SOURCE[k] + ': '), g[k].map(item).join('; ') + '.')));
}
// The builds folded under a card (F1): almost the same build (one change), or more builds of the same weapon.
function plannerFoldedLine(r) {
  if (!r.folded || !r.folded.length) return '';
  const by = x => (planner.rankBy === 'account' ? x.fitAccount : x.fitGame);
  const change = d => (d.out.length && d.in.length ? 'swap ' + d.out.join(', ') + ' for ' + d.in.join(', ') : d.in.length ? 'add ' + d.in.join(', ') : 'remove ' + d.out.join(', '));
  return el('div', { class: 'dim' }, ...r.folded.map(x => el('p', {}, (x.why === 'near' ? 'Almost the same' : 'Another build of this weapon') + ' (' + plannerScoreText(by(x.entry).fit) + '): ' + change(x.diff) + '.')));
}

function plannerSection() {
  const kids = [el('h2', {}, 'Build planner')];
  const wrap = () => el('section', { class: 'section' }, ...kids);
  if (typeof PantheonPlanner === 'undefined' || typeof buildForgeIndex !== 'function' || typeof ledgerTools !== 'function') { kids.push(el('p', { class: 'dim' }, 'The planner is not loaded.')); return wrap(); }
  if (!wiki) { if (!omoikaneWikiAsked) { omoikaneWikiAsked = true; loadWiki().then(omoikaneRedraw); } kids.push(el('p', { class: 'dim' }, 'Reading the tables…')); return wrap(); }
  const P = PantheonPlanner, idx = buildForgeIndex(), prof = planner.profile, sc = planner.scoring;
  kids.push(el('p', { class: 'dim' }, 'Tell Pantheon what you want from a weapon, and it suggests builds. Warframe builds are on the Warframe planner tab; full loadouts come later.'));
  // Settings most players never change (owner, s36: plain pages): under "Advanced settings", with good defaults.
  const advanced = [];

  // ---- What to build, and against what ----
  const slotSel = el('select', { class: 'field', 'aria-label': 'Weapon slot' }, ...Object.entries(PLANNER_SLOTS).map(([k, v]) => el('option', { value: k }, v)));
  slotSel.value = planner.slot;
  slotSel.addEventListener('change', () => { planner.slot = slotSel.value; planner.weaponId = ''; planner.anchorMods = []; planner.anchorArcane = ''; planner.start = null; planner.results = null; plannerRedraw(); });
  const weapons = idx.weapons.filter(w => w.productCategory === planner.slot && !w.claws && P.forWarframes(w));
  const mine = new Set(account && account.arsenal ? account.arsenal.map(forgeRecordId) : []);
  const mr = plannerMr();
  const wSel = el('select', { class: 'field', 'aria-label': 'Weapon to build around' }, el('option', { value: '' }, 'Any weapon (Pantheon picks)'),
    ...weapons.filter(w => (!planner.owned || mine.has(w.uniqueName)) && (plannerMayUse(w) || w.uniqueName === planner.weaponId))
      .map(w => el('option', { value: w.uniqueName }, w.name + (mine.has(w.uniqueName) ? ' (yours)' : mr != null && (Number(w.masteryReq) || 0) > mr ? ' (needs mastery rank ' + w.masteryReq + ')' : ''))));
  // Exalted weapons of the slot (plan 23): each comes with its Warframe, so it is only built when chosen here.
  const exalted = plannerExaltedList().filter(w => !planner.owned || mine.has(w.uniqueName) || w.uniqueName === planner.weaponId);
  if (exalted.length) wSel.append(el('optgroup', { label: 'Exalted weapons (each needs its Warframe)' },
    ...exalted.map(w => el('option', { value: w.uniqueName }, w.name + (w.exalted.frame ? ' · ' + w.exalted.frame : '') + (mine.has(w.uniqueName) ? ' (yours)' : '')))));
  // (Wave G [53], 2026-12-18) A beast's claws, in the melee planner when chosen (like an exalted weapon: built only when
  // picked, scored against the melee weapons' bests). Its own when you have the beast.
  if (planner.slot === 'Melee' && typeof forgeClawsWeapons === 'function') {
    const claws = forgeClawsWeapons().filter(w => !planner.owned || mine.has(w.claws.of) || w.uniqueName === planner.weaponId);
    if (claws.length) wSel.append(el('optgroup', { label: 'Beast claws (each needs its beast)' },
      ...claws.map(w => el('option', { value: w.uniqueName }, w.name + (mine.has(w.claws.of) ? ' (yours)' : '')))));
  }
  wSel.value = planner.weaponId;
  wSel.addEventListener('change', () => { planner.weaponId = wSel.value; planner.exAttack = 0; planner.exRank = null; planner.anchorMods = []; planner.anchorArcane = ''; planner.start = null; planner.results = null; plannerRedraw(); });
  const tSel = el('select', { class: 'field', 'aria-label': 'Target' }, ...PLANNER_TARGETS.filter(t => wiki.enemies && wiki.enemies[t.name]).map(t => el('option', { value: t.name }, t.label)));
  tSel.value = planner.target;
  tSel.addEventListener('change', () => { planner.target = tSel.value; planner.results = null; plannerRedraw(); });
  const lvl = el('input', { class: 'field', type: 'number', min: '1', max: '9999', value: String(planner.level), 'aria-label': 'Enemy level', style: 'width:6em' });
  lvl.addEventListener('change', () => { planner.level = Math.max(1, Math.min(9999, Number(lvl.value) || 100)); planner.results = null; plannerRedraw(); });
  const box = (label, get, set) => { const cb = el('input', { type: 'checkbox' }); cb.checked = get(); cb.addEventListener('change', () => { set(cb.checked); planner.results = null; plannerRedraw(); }); return el('label', {}, cb, ' ' + label); };
  kids.push(el('p', {}, 'Slot ', slotSel, ' · Build around ', wSel, ' ', clearSelection('planner-weapon')),
    el('p', {}, 'Target ', tSel, ' level ', lvl, ' ', box('Steel Path', () => planner.steelPath, v => { planner.steelPath = v; }), ' · ',
      box('Only what I own', () => planner.owned, v => { planner.owned = v; planner.weaponId = ''; }), ' · ',
      mr != null ? box('Within my mastery rank (' + mr + ')', () => planner.mrOnly, v => { planner.mrOnly = v; }) : '', mr != null ? ' · ' : '',
      box('Forma allowed', () => planner.forma, v => { planner.forma = v; }), ' · ',
      (() => {
        // Armour already removed by something outside the weapon's build (plan 20 11b item 11).
        const st = el('input', { class: 'field field-small', type: 'number', min: '0', max: '100', step: '1', value: String(plannerStrip()), 'aria-label': 'Enemy armour already removed, in percent' });
        st.addEventListener('change', () => { planner.scoring.fight.strip = Math.max(0, Math.min(100, Math.round(Number(st.value) || 0))); plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); });
        return el('label', { 'aria-description': 'What your Warframe, your squad or an aura already takes off the enemy\'s armour before the weapon hits: Corrosive Projection, an armour-stripping ability. 100 is no armour left. Armour the weapon\'s own Corrosive statuses remove is counted with "Include damage over time".' }, 'Enemy armour already removed ', st, ' % \u00b7 ');
      })(),
      box('Include damage over time (slower)', () => !!planner.scoring.fight.status, v => { planner.scoring.fight.status = v; plannerStore.set('scoring', planner.scoring); })),
    (() => {
      // Headshots: the share of hits that land on a weak point (guns; the engine leaves melee out), worked out as
      // Hephaestus does (weak point multiplier, headshot mods, weak point critical chance, mods that need a headshot).
      const f = planner.scoring.fight;
      if (planner.slot === 'Melee') return '';
      const hs = el('input', { class: 'field', type: 'number', min: '0', max: '100', step: '5', value: String(f.weakPointShare || 0), style: 'width:5em', 'aria-label': 'Headshots, percent of hits' });
      hs.addEventListener('change', () => { f.weakPointShare = Math.max(0, Math.min(100, Math.round(Number(hs.value) || 0))); plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); });
      return el('p', {}, 'Headshots: ', hs, '% of your hits ', el('span', { class: 'dim' }, '(headshot mods such as Argon Scope count when this is above 0)'));
    })(),
    (() => {
      // Melee: how the weapon is used, the combo and the stance (shown); the Incarnon form's time, wide beams and the
      // perk conditions go under "Advanced settings".
      const f = planner.scoring.fight;
      const save = () => { plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); };
      // Incarnon: time in the form, the wide-attack width, and the perk conditions you say hold.
      const inc = el('input', { class: 'field', type: 'number', min: '0', max: '100', step: '10', value: String(Math.round((f.incarnonShare == null ? 0.5 : f.incarnonShare) * 100)), style: 'width:5em', 'aria-label': 'Time in Incarnon form, percent' });
      inc.addEventListener('change', () => { f.incarnonShare = Math.max(0, Math.min(100, Number(inc.value) || 0)) / 100; save(); });
      const incFrom = el('select', { class: 'field', 'aria-label': 'Time in Incarnon form from' }, el('option', { value: 'charge' }, 'worked out from how it charges'), el('option', { value: 'set' }, 'I\'ll set it'));
      incFrom.value = f.incarnonFrom === 'set' ? 'set' : 'charge';
      incFrom.addEventListener('change', () => { f.incarnonFrom = incFrom.value; save(); });
      const wide = el('input', { class: 'field', type: 'number', min: '0', max: '10', step: '0.5', value: String(f.wideWidth == null ? 1 : f.wideWidth), style: 'width:4em', 'aria-label': 'Width of wide beams and projectiles, metres' });
      wide.addEventListener('change', () => { f.wideWidth = Math.max(0, Math.min(10, Number(wide.value) || 0)); save(); });
      const W = typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.WHEN : {};
      f.perkWhen = f.perkWhen || {};
      const whenBoxes = Object.entries(W).filter(([k]) => planner.slot === 'Melee' ? k !== 'noPrimary' : k !== 'meleeOnly').map(([k, v]) => {
        const cb = el('input', { type: 'checkbox' }); cb.checked = !!f.perkWhen[k];
        cb.addEventListener('change', () => { f.perkWhen[k] = cb.checked; save(); });
        return el('label', { style: 'margin-right:10px' }, cb, ' ' + v.label);
      });
      advanced.push(el('div', {},
        el('p', {}, 'Time in Incarnon form: ', incFrom, f.incarnonFrom === 'set' ? el('span', {}, ' ', inc, '% of the time') : '', ' ', el('span', { class: 'dim' }, f.incarnonFrom === 'set'
          ? '(0 = never, 100 = always)'
          : planner.slot === 'Melee' ? '(from how long the form lasts and how fast you get back in)' : '(guns charge it with headshots, so the headshot setting matters)')),
        planner.slot !== 'Melee' ? el('p', {}, 'Wide beams and projectiles: ', wide, ' m across ', el('span', { class: 'dim' }, '(an estimate: the wiki gives no width)')) : '',
        el('p', {}, 'Incarnon evolutions that need something: ', ...whenBoxes),
        el('p', { class: 'dim' }, 'Tick what is true in your missions. Evolutions that depend on the build itself (headshots, statuses, magazine, crit chance) are worked out from it.')));
      if (planner.slot === 'Melee') {
        const st = el('select', { class: 'field', 'aria-label': 'Melee attacks' }, el('option', { value: 'normal' }, 'normal swings'), el('option', { value: 'heavy' }, 'heavy attacks'), el('option', { value: 'slam' }, 'slams'), el('option', { value: 'heavySlam' }, 'heavy slams'));
        st.value = f.meleeAttack || 'normal';
        st.addEventListener('change', () => { f.meleeAttack = st.value; save(); });
        // Stance combos (the wiki's stance table): the best of the class, none, or one by name.
        const names = wiki && wiki.stances ? [...new Set(Object.values(wiki.stances).filter(s => s && !s.conclaveOnly && !s.stancelessStance && !s.uniqueToWeapon).map(s => s.name))].sort() : [];
        const stance = el('select', { class: 'field', 'aria-label': 'Stance' }, el('option', { value: 'best' }, 'the best one for this weapon'), el('option', { value: 'none' }, 'none'), ...names.map(n => el('option', { value: n }, n)));
        stance.value = f.stance || 'best';
        stance.addEventListener('change', () => { f.stance = stance.value; save(); });
        const combo = el('input', { class: 'field', type: 'number', min: '1', max: '12', step: '1', value: String(f.comboMultiplier || 1), style: 'width:4em', 'aria-label': 'Combo multiplier' });
        combo.addEventListener('change', () => { f.comboMultiplier = Math.max(1, Math.min(12, Math.round(Number(combo.value) || 1))); save(); });
        const slam = el('input', { class: 'field', type: 'number', min: '0.3', max: '5', step: '0.1', value: String(f.slamSeconds || 1), style: 'width:4em', 'aria-label': 'Seconds per slam' });
        slam.addEventListener('change', () => { f.slamSeconds = Math.max(0.3, Math.min(5, Number(slam.value) || 1)); save(); });
        return el('div', {}, el('p', {}, 'You mostly use: ', st, ' · combo ×', combo, f.meleeAttack === 'slam' ? el('span', {}, ' · a slam every ', slam, ' s') : '', ' · stance: ', stance),
          el('p', { class: 'dim' }, 'Combo boosts heavy attacks and heavy slams (and mods like Blood Rush). With a stance, Pantheon uses its strongest combo.' + (planner.owned ? ' Only stances you own.' : '')));
      }
      return '';
    })(),
    (() => {
      // A held exalted weapon: the Ability Strength it is worked out at, and what is and is not counted.
      const xw = planner.weaponId ? plannerWeaponById(idx, planner.weaponId) : null, x = xw && xw.exalted;
      if (!x) return '';
      if (x.plain) return el('p', { class: 'dim' }, xw.name + ' is not scaled by an ability: Ability Strength does not change it.');
      const box = el('input', { class: 'field field-small', type: 'number', min: '10', max: '1000', step: '1', value: String(planner.exStrength), 'aria-label': 'Ability Strength in percent' });
      const n = v => (Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale());
      const setStrength = v => { planner.exStrength = Math.max(10, Math.min(1000, Math.round(Number(v) || 100))); plannerStore.set('exStrength', planner.exStrength); planner.results = null; plannerRedraw(); };
      box.addEventListener('change', () => setStrength(box.value));
      const fs = plannerForgeStrength(x.frame);
      const top = x.follows ? x.follows.values.length - 1 : 0;
      const rankSel = top > 0 ? el('select', { class: 'field field-small', 'aria-label': 'Ability rank' }, ...Array.from({ length: top + 1 }, (_, i) => el('option', { value: String(i) }, i === top ? 'rank ' + i + ' (top)' : 'rank ' + i))) : null;
      if (rankSel) { rankSel.value = String(x.rank); rankSel.addEventListener('change', () => { const v = Number(rankSel.value); planner.exRank = v >= top ? null : v; planner.results = null; plannerRedraw(); }); }
      const atkSel = planner.slot !== 'Melee' && x.attacks > 1 ? el('select', { class: 'field field-small', 'aria-label': 'Attack to build for' }, ...x.attackNames.map((nm, i) => el('option', { value: String(i) }, nm))) : null;
      if (atkSel) { atkSel.value = String(x.attackIndex); atkSel.addEventListener('change', () => { planner.exAttack = Number(atkSel.value) || 0; planner.results = null; plannerRedraw(); }); }
      // (2026-12-22) A weapon that ramps while firing (the Regulators): the first burst or the full ramp, said in words.
      const rampSel = x.rampable ? el('select', { class: 'field field-small', 'aria-label': 'Ramp shown' }, el('option', { value: 'full' }, 'the full ramp (sustained fire)'), el('option', { value: 'first' }, 'the first burst')) : null;
      if (rampSel) { rampSel.value = planner.exRamp; rampSel.addEventListener('change', () => { planner.exRamp = rampSel.value === 'first' ? 'first' : 'full'; plannerStore.set('exRamp', planner.exRamp); planner.results = null; plannerRedraw(); }); }
      return el('div', {},
        atkSel ? el('p', {}, 'Build for its ', atkSel, el('span', { class: 'dim' }, ' (one attack at a time is counted)')) : '',
        rampSel ? el('p', {}, 'Damage at ', rampSel, el('span', { class: 'dim' }, ' ' + (x.ramp ? 'Shown at ' + (x.ramp.kind === 'full' ? 'the full ramp, x' : 'the first burst, x') + (Math.round(x.ramp.factor * 1000) / 1000) + ': ' + x.ramp.words + '. ' : '') + (x.fireRateRamp || ''))) : '',
        el('p', {}, (x.frame || 'Your Warframe') + '\'s Ability Strength ', box, ' % ',
          fs ? (fs.percent === planner.exStrength ? el('span', { class: 'dim' }, '(as your ' + fs.frame + ' build in Hephaestus) ') : el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => setStrength(fs.percent) }, 'Use my ' + fs.frame + ' build in Hephaestus (' + fs.percent + '%)'))
            : el('span', { class: 'dim' }, '(100 is no Strength mods; open ' + (x.frame || 'the Warframe') + ' in Hephaestus\'s Warframe tab to take its build\'s) '),
          rankSel ? ' · ' + (x.ability || 'Ability') + ' at ' : '', rankSel || ''),
        el('p', { class: 'dim' }, xw.name + ' hits for ' + n(x.base) + ' at ' + (x.ability || 'its ability') + '\'s ' + (x.rank === top ? 'top rank' : 'rank ' + x.rank) + ', ' + n(PantheonWeapon.bareHit(xw)) + ' at ' + planner.exStrength + '% Strength' + (x.ramp ? ' and ' + (x.ramp.kind === 'full' ? 'the full ramp' : 'the first burst') : '') + ', before its own mods. '
          + (x.attacks > 1 ? (planner.slot === 'Melee' ? 'Heavy attacks and slams are counted as the game files\' multiple of a normal hit. ' : 'Only its ' + x.attack.toLowerCase() + ' is counted. ') : '') + 'It is scored against the best normal ' + PLANNER_SLOTS[planner.slot].toLowerCase() + ' weapons; what it costs in energy is on each suggestion.'));
    })(),
    (planner.weaponId ? P.takesValence(plannerWeaponById(idx, planner.weaponId)) : true) ? el('p', { class: 'dim' },'Kuva, Tenet and Coda weapons get the best bonus element for the build, at 60%' + (planner.owned ? ' (yours keep their own).' : '.')) : '',
    planner.scoring.fight.status ? el('p', { class: 'dim' }, 'Damage includes damage over time: bleeds, burns, poison, Viral and the like. The first run takes about a minute.')
      : el('p', { class: 'dim' }, 'Damage counts direct hits. Tick "Include damage over time" for bleeds, burns and poison.'));

  // Galvanized and Condition Overload: the status types on the target, from the build and, when ticked, from your
  // Warframe's abilities and companion (its weapon and abilities). Under "Advanced settings".
  {
    const f = planner.scoring.fight;
    const save = () => { plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); };
    const outside = el('input', { type: 'checkbox' }); outside.checked = !!f.outsideOn;
    outside.addEventListener('change', () => { f.outsideOn = outside.checked; save(); });
    const kinds = PantheonDamage.BASIC;   // (normalise, 2026-12-19) engine/damage.js, in its order
    const picks = f.outsideOn ? kinds.map(t => {
      const cb = el('input', { type: 'checkbox' }); cb.checked = (f.outsideStatuses || []).includes(t);
      cb.addEventListener('change', () => { const set = new Set(f.outsideStatuses || []); if (cb.checked) set.add(t); else set.delete(t); f.outsideStatuses = [...set]; save(); });
      return el('label', { style: 'margin-right:10px' }, cb, ' ' + t);
    }) : [];
    advanced.push(el('p', {}, el('b', {}, 'Galvanized mods and Condition Overload: '),
      f.statusTypesFrom === 'fixed' ? 'counting ' + f.statusTypes + ' statuses on the enemy (your setting under "Change how builds are scored"). '
        : 'counting the statuses the build keeps on the enemy. ',
      el('label', {}, outside, ' Also count statuses my Warframe or companion applies')),
      f.outsideOn ? el('p', {}, 'Statuses they keep on the enemy: ', ...picks) : '',
      f.outsideOn ? (() => {
        // Plan 20 11b item 12 (s48): pick the Warframe and its abilities' own statuses are ticked (the wiki's ability
        // table); a companion's, and what an any-status Warframe is set up for, are still ticked by hand.
        const N = typeof PantheonNeeds !== 'undefined' && PantheonNeeds.frameStatuses && wiki.abilities ? PantheonNeeds : null;
        const frames = N && typeof framePlannerFrames === 'function' ? framePlannerFrames().map(x => x.name) : [];
        if (!frames.length) return el('p', { class: 'dim' }, 'Tick the statuses your Warframe or companion keeps on the enemy.');
        const sel = el('select', { class: 'field field-small', 'aria-label': 'Take the statuses of this Warframe\'s abilities' }, el('option', { value: '' }, 'Take them from a Warframe\u2026'), ...frames.map(n => el('option', { value: n }, n)));
        sel.value = f.outsideFrame && frames.includes(f.outsideFrame) ? f.outsideFrame : '';
        sel.addEventListener('change', () => { f.outsideFrame = sel.value; if (sel.value) f.outsideStatuses = N.frameStatuses(wiki.abilities, sel.value).types.filter(t => kinds.includes(t)); save(); });
        const st = f.outsideFrame && frames.includes(f.outsideFrame) ? N.frameStatuses(wiki.abilities, f.outsideFrame) : null;
        return el('p', { class: 'dim' }, sel, ' ', !st ? 'Pick your Warframe and Pantheon ticks what its abilities deal; a companion\'s you tick yourself.'
          : (st.types.length ? f.outsideFrame + '\'s abilities deal ' + st.types.map(t => t + ' (' + st.by[t] + ')').join(', ') + ', by the wiki\'s ability table.' : 'The wiki\'s ability table lists no damage with a status for ' + f.outsideFrame + '\'s abilities.')
            + (st.any ? ' ' + f.outsideFrame + ' can apply almost any status when set up for it: tick what yours does.' : '') + ' A companion\'s you tick yourself.');
      })() : '');
  }

  // (2026-12-26) Arcane Thermodynamic on the Warframe: Heat and Cold on every weapon.
  if (plannerThermodynamic()) {
    const f = planner.scoring.fight, cb = el('input', { type: 'checkbox' }); cb.checked = !!f.thermodynamic;
    cb.addEventListener('change', () => { f.thermodynamic = cb.checked; plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); });
    advanced.push(el('p', {}, el('label', {}, cb, ' Count Arcane Thermodynamic on my Warframe'), el('span', { class: 'dim' }, ' (top rank, all 10 stacks of Heat and of Cold; Melee Influence spreads them too)')));
  }

  // Anchors for a chosen weapon: mods and an arcane held fixed.
  if (planner.weaponId) {
    const w = plannerWeaponById(idx, planner.weaponId);
    const c = w ? plannerCandidates(idx, w, planner.owned) : { mods: [], exilus: [], arcanes: [] };
    const modSel = el('select', { class: 'field', 'aria-label': 'Hold a mod fixed' }, el('option', { value: '' }, 'Hold a mod fixed…'),
      ...c.mods.concat(c.exilus).filter(x => !planner.anchorMods.includes(x.mod.uniqueName)).sort((a, b) => a.mod.name.localeCompare(b.mod.name)).map(x => el('option', { value: x.mod.uniqueName }, x.mod.name)));
    modSel.addEventListener('change', () => { if (modSel.value) planner.anchorMods.push(modSel.value); plannerRedraw(); });
    const arcSel = el('select', { class: 'field', 'aria-label': 'Hold an arcane fixed' }, el('option', { value: '' }, 'Any arcane'), ...c.arcanes.map(x => el('option', { value: x.mod.uniqueName }, x.mod.name)));
    arcSel.value = planner.anchorArcane;
    arcSel.addEventListener('change', () => { planner.anchorArcane = arcSel.value; plannerRedraw(); });
    const held = planner.anchorMods.map(id => { const m = idx.modById.get(id); return el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Let go of ' + (m ? m.name : id), onclick: () => { planner.anchorMods = planner.anchorMods.filter(x => x !== id); plannerRedraw(); } }, (m ? m.name : id) + ' ✕'); });
    kids.push(el('p', {}, 'Held fixed: ', ...(held.length ? held : [el('span', { class: 'dim' }, 'nothing ')]), ' ', modSel, ' ', arcSel));

    // Start from your own config (or a build saved in Hephaestus): each slot Keep, Prefer to keep or Free.
    const configs = plannerConfigs(idx, w);
    if (configs.length) {
      if (planner.start && planner.start.build.weapon.uniqueName !== planner.weaponId) planner.start = null;
      const cSel = el('select', { class: 'field', 'aria-label': 'Start from a config' }, el('option', { value: '' }, 'Start from nothing'), ...configs.map(e => el('option', { value: e.key }, e.label)));
      cSel.value = planner.start ? planner.start.key : '';
      cSel.addEventListener('change', () => {
        const e = configs.find(x => x.key === cSel.value);
        try { planner.start = e ? plannerStartFrom(idx, e) : null; } catch (err) { planner.start = null; planner.message = 'That config could not be read (' + err.message + ').'; }
        planner.results = null; plannerRedraw();
      });
      const rowsStart = [];
      if (planner.start) {
        const st = planner.start;
        const lock = (cur, get, set) => {
          const s = el('select', { class: 'field', 'aria-label': 'Keep or change' }, el('option', { value: 'keep' }, 'Keep'), el('option', { value: 'prefer' }, 'Prefer not to change'), el('option', { value: 'free' }, 'Free'));
          s.value = get();
          s.addEventListener('change', () => { set(s.value); planner.results = null; plannerRedraw(); });
          return s;
        };
        const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Slot'), el('th', {}, 'In your config'), el('th', {}, 'Pantheon may')));
        st.build.mods.forEach((s, j) => { if (s) t.append(el('tr', {}, el('td', {}, 'Slot ' + (j + 1)), el('td', {}, (s.mod.name || 'Riven') + ' (' + s.rank + ')'), el('td', {}, s.mod.uniqueName ? lock(s, () => st.locks.mods[j], v => { st.locks.mods[j] = v; }) : 'Keep (a riven)'))); });
        if (st.build.exilus) t.append(el('tr', {}, el('td', {}, 'Exilus'), el('td', {}, st.build.exilus.mod.name + ' (' + st.build.exilus.rank + ')'), el('td', {}, lock(null, () => st.locks.exilus, v => { st.locks.exilus = v; }))));
        if (st.build.arcane) t.append(el('tr', {}, el('td', {}, 'Arcane'), el('td', {}, st.build.arcane.mod.name + ' (' + st.build.arcane.rank + ')'), el('td', {}, lock(null, () => st.locks.arcane, v => { st.locks.arcane = v; }))));
        const empty = st.build.mods.filter(s => !s).length;
        rowsStart.push(el('div', { class: 'table-wrap' }, t),
          el('p', { class: 'dim' }, 'Keep: never changed. Prefer not to change: Pantheon swaps it only when the gain is worth more than ' + (planner.scoring.changeCost != null ? planner.scoring.changeCost : 0.5) + ' of fit (set under the scoring). Free: Pantheon fills it as it sees fit.' + (empty ? ' Your ' + empty + ' empty slot' + PantheonFormat.word(empty, ' is', 's are') + ' free.' : '') + ' Your config as it is is shown first among the suggestions, to compare with.'));
      }
      kids.push(el('p', {}, 'Start from ', cSel), ...rowsStart);
    }
  }

  // ---- The profile ----
  const presetSel = el('select', { class: 'field', 'aria-label': 'Mission objective preset' }, el('option', { value: '' }, 'Objective preset…'),
    ...Object.entries(P.PRESETS).map(([k, p]) => el('option', { value: k }, p.name)),
    ...Object.keys(plannerStore.get('presets', {})).map(n => el('option', { value: 'my:' + n }, 'Mine: ' + n)));
  presetSel.value = prof.preset || '';
  presetSel.addEventListener('change', () => {
    const v = presetSel.value;
    if (v.startsWith('my:')) planner.profile = JSON.parse(JSON.stringify(plannerStore.get('presets', {})[v.slice(3)]));
    else if (v) planner.profile = P.profileFrom(v);
    plannerStore.set('profile', planner.profile); plannerRedraw();
  });
  const savePreset = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
    const name = (window.prompt('Name for this profile:') || '').trim().slice(0, 40);
    if (!name) return;
    const all = plannerStore.get('presets', {}); all[name] = Object.assign({}, planner.profile, { preset: 'my:' + name }); plannerStore.set('presets', all);
    planner.profile.preset = 'my:' + name; plannerStore.set('profile', planner.profile); plannerRedraw();
  } }, 'Save as my preset');
  const rows = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'What you want'), el('th', {}, 'How much it matters'), el('th', {}, 'Minimum'), el('th', {}, 'Can a weapon help?')));
  for (const s of P.SPOKES) {
    const range = el('input', { type: 'range', min: '0', max: '10', step: '1', value: String(prof.sliders[s]), 'aria-label': PLANNER_PLAIN_SPOKE[s] + ': how much it matters' });
    const num = el('span', {}, ' ' + prof.sliders[s]);
    range.addEventListener('input', () => { num.textContent = ' ' + range.value; });
    range.addEventListener('change', () => { prof.sliders[s] = Number(range.value); prof.preset = null; plannerStore.set('profile', prof); plannerRedraw(); });
    const floor = el('input', { class: 'field', type: 'number', min: '0', max: '10', step: '0.5', value: prof.floors[s] == null ? '' : String(prof.floors[s]), placeholder: 'none', style: 'width:5em', 'aria-label': PLANNER_PLAIN_SPOKE[s] + ' minimum' });
    floor.addEventListener('change', () => { prof.floors[s] = floor.value === '' ? null : Math.max(0, Math.min(10, Number(floor.value))); prof.preset = null; plannerStore.set('profile', prof); plannerRedraw(); });
    rows.append(el('tr', {}, el('td', {}, PLANNER_PLAIN_SPOKE[s]), el('td', {}, range, num), el('td', {}, floor), el('td', { class: 'dim' }, P.WEAPON_CANNOT[s] ? 'No (' + P.WEAPON_CANNOT[s] + ')'
      : s === 'survival' ? (sc.measures.protectProcs.on !== false ? 'A little (Puncture makes enemies hit softer)' : 'Not counted (can be turned on under "Change how builds are scored")')
      : s === 'crowdControl' ? 'Yes (Cold, Impact, Blast, Electricity and Radiation statuses)' : 'Yes')));
  }
  kids.push(el('h3', {}, 'What you want'), el('div', { style: 'display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start' },
    el('div', {}, el('p', {}, presetSel, ' ', savePreset, ' ', el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { planner.profile = P.profileFrom(prof.preset && P.PRESETS[prof.preset] ? prof.preset : 'steelPath'); plannerStore.set('profile', planner.profile); plannerRedraw(); } }, 'Back to the baseline')),
      el('div', { class: 'table-wrap' }, rows),
      (() => {
        // The crowd (owner s34: it comes with the objective preset and can be changed): enemies in reach, how far apart,
        // how much of the fight is against groups, and how far away you fight.
        const cr = prof.crowd = P.crowdOf(prof);
        const num2 = (key, attrs, label, read) => {
          const i = el('input', Object.assign({ class: 'field', type: 'number', style: 'width:5em', 'aria-label': label, value: String(read ? read(cr[key]) : cr[key]) }, attrs));
          i.addEventListener('change', () => { const v = Number(i.value); cr[key] = key === 'share' ? Math.max(0, Math.min(100, v || 0)) / 100 : key === 'size' ? Math.max(1, Math.min(50, Math.round(v || 1))) : Math.max(0.5, Math.min(100, v || 1)); prof.preset = null; plannerStore.set('profile', prof); planner.results = null; plannerRedraw(); });
          return i;
        };
        return el('div', {}, el('p', {}, el('b', {}, 'Your fights: '), 'groups of ', num2('size', { min: '1', max: '50', step: '1' }, 'Enemies in a group'), ' enemies, ', num2('spacing', { min: '0.5', max: '20', step: '0.5' }, 'Metres between enemies'), ' m apart; ',
          num2('share', { min: '0', max: '100', step: '10' }, 'Share of the fight against groups, percent', v => Math.round(v * 100)), '% of the time against groups; you fight from ', num2('distance', { min: '1', max: '100', step: '1' }, 'Engagement distance, metres'), ' m away'),
          el('p', { class: 'dim' }, 'These come with the mission type. They are estimates: change them to match how you play.'));
      })(),
      el('p', { class: 'dim' }, 'Sliders say how much each thing matters to you. A minimum is a score a build must reach. Builds are never marked down for doing more than you asked.')),
    plannerRadar(prof.sliders, null, null, 240)));

  // Advanced settings (owner, s36: plain pages): kept open while you change them.
  if (advanced.length) { const adv = el('details', { ontoggle: e => { planner.showAdvanced = e.target.open; } }, el('summary', {}, 'Advanced settings'), ...advanced); if (planner.showAdvanced) adv.open = true; kids.push(adv); }

  // ---- Scoring (customisable) ----
  const scoringBox = el('div', {});
  if (planner.showScoring) {
    const n = (val, set, attrs) => { const i = el('input', Object.assign({ class: 'field', type: 'number', step: '0.1', value: String(val), style: 'width:5em' }, attrs || {})); i.addEventListener('change', () => { set(Number(i.value)); plannerStore.set('scoring', sc); planner.results = null; plannerRedraw(); }); return i; };
    const on = (k) => { const cb = el('input', { type: 'checkbox' }); cb.checked = sc.measures[k].on !== false; cb.addEventListener('change', () => { sc.measures[k].on = cb.checked; plannerStore.set('scoring', sc); planner.results = null; plannerRedraw(); }); return cb; };
    scoringBox.append(
      el('p', {}, 'Halvings from the best to a score of 0: ', n(sc.doublings, v => { sc.doublings = Math.max(1, v || 6); }, { step: '1', min: '1', 'aria-label': 'Halvings from the best to a score of 0' }),
        ' · Fit a change to a "prefer not to change" slot costs: ', n(sc.changeCost != null ? sc.changeCost : 0.5, v => { sc.changeCost = Math.max(0, v || 0); }, { 'aria-label': 'Cost of a change to a "prefer not to change" slot' })),
      el('p', {}, el('label', {}, on('weaponDamage'), ' Weapon power: damage per second against the target'), el('br', {}),
        el('label', {}, on('ccProcs'), ' Crowd control: crowd-control statuses per second'), el('br', {}),
        el('label', {}, on('protectProcs'), ' Survival: statuses per second that lower enemy damage')),
      el('p', {}, 'Counted up to: crowd control ', n(sc.caps ? sc.caps.crowdControl : 0, v => { sc.caps = sc.caps || {}; sc.caps.crowdControl = Math.max(0, v || 0); }, { step: '1', 'aria-label': 'Crowd control counted up to (statuses a second)' }),
        ' statuses a second, survival ', n(sc.caps ? sc.caps.survival : 0, v => { sc.caps = sc.caps || {}; sc.caps.survival = Math.max(0, v || 0); }, { step: '1', 'aria-label': 'Survival counted up to (statuses a second)' }), ' (0 = no ceiling)'),
      el('p', {}, 'Crowd control per status: ', ...Object.keys(sc.ccWeights).map(t => el('span', {}, t + ' ', n(sc.ccWeights[t], v => { sc.ccWeights[t] = Math.max(0, v || 0); }, { 'aria-label': 'Crowd control weight: ' + t }), ' '))),
      el('p', {}, 'Survival per status: ', ...Object.keys(sc.survivalWeights).map(t => el('span', {}, t + ' ', n(sc.survivalWeights[t], v => { sc.survivalWeights[t] = Math.max(0, v || 0); }, { 'aria-label': 'Survival weight: ' + t }), ' '))),
      el('p', {}, 'Fight conditions: status types on the target for Galvanized and Condition Overload ', (() => {
        const s2 = el('select', { class: 'field', 'aria-label': 'Status types counted' }, el('option', { value: 'build' }, 'counted from the build'), el('option', { value: 'fixed' }, 'a fixed number'));
        s2.value = sc.fight.statusTypesFrom === 'fixed' ? 'fixed' : 'build';
        s2.addEventListener('change', () => { sc.fight.statusTypesFrom = s2.value; plannerStore.set('scoring', sc); planner.results = null; plannerRedraw(); });
        return s2;
      })(), sc.fight.statusTypesFrom === 'fixed' ? el('span', {}, ' ', n(sc.fight.statusTypes, v => { sc.fight.statusTypes = Math.max(0, Math.round(v || 0)); }, { step: '1', 'aria-label': 'Status types on the target' })) : '',
        ' · Galvanized and arcane stacks full ', (() => { const cb = el('input', { type: 'checkbox', 'aria-label': 'Galvanized and arcane stacks full' }); cb.checked = sc.fight.arcaneStacks > 0; cb.addEventListener('change', () => { sc.fight.arcaneStacks = sc.fight.galvanizedStacks = cb.checked ? 99 : 0; plannerStore.set('scoring', sc); planner.results = null; plannerRedraw(); }); return cb; })()),
      el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
        const name = (window.prompt('Name for this scoring:') || '').trim().slice(0, 40);
        if (!name) return;
        const all = plannerStore.get('scorings', {}); all[name] = sc; plannerStore.set('scorings', all); plannerRedraw();
      } }, 'Save this scoring'), ' ',
        ...Object.keys(plannerStore.get('scorings', {})).map(name => el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { planner.scoring = JSON.parse(JSON.stringify(plannerStore.get('scorings', {})[name])); plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); } }, 'Use ' + name)), ' ',
        el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { planner.scoring = P.baseline(); plannerStore.set('scoring', planner.scoring); planner.results = null; plannerRedraw(); } }, 'Back to the baseline')));
  }
  kids.push(el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { planner.showScoring = !planner.showScoring; plannerRedraw(); } }, planner.showScoring ? 'Hide the scoring' : 'Change how builds are scored')), scoringBox);

  // ---- Run ----
  const rankSel = el('select', { class: 'field', 'aria-label': 'Rank suggestions by' }, el('option', { value: 'game' }, 'Compare with the best in the game'), el('option', { value: 'account' }, 'Compare with my own best gear'));
  rankSel.value = planner.rankBy;
  rankSel.addEventListener('change', () => {
    planner.rankBy = rankSel.value;
    if (planner.results) { const by = r => (planner.rankBy === 'account' ? r.fitAccount : r.fitGame); planner.results.sort((a, b) => (by(b).ok - by(a).ok) || by(b).fit - by(a).fit); planner.why = {}; }
    plannerRedraw();
  });
  const go = el('button', { class: 'btn', type: 'button', onclick: () => plannerRun() }, 'Suggest builds');
  if (planner.running) go.setAttribute('disabled', 'disabled');
  kids.push(el('p', {}, go, ' ', rankSel),
    el('p', { id: 'planner-progress', role: 'status', class: 'dim' }, planner.running ? 'Working…' : planner.message || ''));

  // ---- Suggestions ----
  if (planner.results) {
    if (!planner.results.length) kids.push(el('p', {}, 'Nothing fits. Lower a minimum, or let go of something held fixed.'));
    const sensView = plannerSensView();
    if (sensView && sensView.n > 1 && sensView.checks) kids.push(el('p', {}, sensView.steady ? el('b', {}, '✓ These suggestions hold up even if your missions play out differently.')
      : el('span', {}, el('b', {}, '⚠ Some of these are close calls. '), 'Which is best depends on how your missions play out; each card says what would change it.')));
    const hasAccountBests = Object.keys(((planner.bestsShown || {}).account) || {}).length > 0;
    const n0 = x => Math.round(x).toLocaleString(PantheonFormat.locale());
    planner.results.forEach((r, i) => {
      const fg = r.fitGame, fa = r.fitAccount;
      const slotsText = r.build.mods.map((s, j) => s ? s.mod.name + ' (' + s.rank + ')' : null).filter(Boolean).join(', ');
      const scoreLine = sc2 => P.SPOKES.filter(s => sc2[s] != null).map(s => PLANNER_PLAIN_SPOKE[s] + ' ' + plannerScoreText(sc2[s])).join(' · ');
      const card = el('div', { class: 'card', style: 'margin:8px 0;padding:8px' });
      const why = planner.why[i];
      const missing = r.ownedOnly ? [] : PantheonPlanner.missing(r.build, plannerOwnedRank);
      const goals = r.ownedOnly ? [] : plannerMissingGoals(r);
      // An Incarnon weapon: its evolutions and the three states (owner s34): the base weapon, with the adapter
      // (the perks on the normal attack) and in the form (the perks on the form).
      const tiers = plannerPerkTiers(r.weapon, r.ownedOnly);
      const isIncarnon = tiers.length || plannerIncarnonMode(r.weapon) || plannerMeleeForm(r.weapon);
      const st = isIncarnon ? r.states || (r.states = plannerIncarnonStates(r)) : null;
      const picked = tiers.map((c, ti) => r.build.perks && r.build.perks[ti]).filter(Boolean);
      const maths = el('details', { ontoggle: e => { r.showMaths = e.target.open; } }, el('summary', {}, 'How we worked it out'),
        el('p', { class: 'dim' }, 'Capacity: ' + (r.forma ? r.forma + ' Forma (for the mods the weapon has no slot of their polarity for).' : 'fits without Forma.') + ' Slot polarities: '
          + (r.polFrom === 'saved' ? 'your correction from Hephaestus.' : r.polFrom === 'account' ? 'your Forma from your account and the weapon\'s own (wiki); correct them in Hephaestus if they differ.' : 'the weapon\'s own (wiki); correct them in Hephaestus if they differ.')),
        ...P.SPOKES.filter(s => r.measures[s]).map(s => el('p', { class: 'dim' }, el('b', {}, P.SPOKE_LABEL[s] + ': '), r.measures[s].how + '.')),
        el('p', { class: 'dim' }, 'Match with what you asked for: ' + plannerScoreText(fg.fit) + ' against the best in the game, ' + plannerScoreText(fa.fit) + ' against your own best gear. Per spoke against the game: ' + scoreLine(r.game) + '; against your gear: ' + scoreLine(r.account) + '.'),
        st ? el('p', { class: 'dim' }, 'Installing the Incarnon adapter changes nothing by itself; the evolutions do, on both attacks unless the wiki says one.' + (r.ownedOnly ? (plannerOwnedWeapon(r.weapon) && plannerOwnedWeapon(r.weapon).skillTree ? ' These are the evolutions you chose in the game, read from your account.' : ' Your account does not say which evolutions you chose; these are the best for this build.') : '')) : '',
        picked.length ? el('p', { class: 'dim' }, 'Evolutions: ' + picked.map(pk => pk.name + ' (' + PantheonIncarnon.perkText(pk) + ')').join('; ') + '.') : '',
        (() => {
          const c = sensView && sensView.cards.get(r);
          return c && c.flips.length ? el('p', { class: 'dim' }, 'Close calls (each guessed setting moved to half and double, the top ' + sensView.n + ' worked out again): ' + c.flips.map(f => '#' + f.from + ' → #' + f.to + ' with ' + f.text).join('; ') + '.') : '';
        })(),
        el('p', { class: 'dim' }, el('b', {}, 'Where the numbers come from')), plannerSourcesList(r),
        el('p', { class: 'dim' }, 'Estimates are numbers Pantheon chose where no game file or wiki page gives one. The ones that are settings are moved to half and double to check whether the order of the top suggestions holds.'));
      if (r.showMaths) maths.open = true;
      card.append(el('div', { style: 'display:flex;gap:16px;flex-wrap:wrap' },
        plannerRadar(prof.sliders, r.game, r.account, 200),
        el('div', { style: 'flex:1;min-width:260px' },
          // (Redesign, s57) The head of a suggestion: its place, picture and name, how well it fits what you asked for as a
          // ring, the verdict as pills, the spokes as bars, and the four weapon grades Thoth shows (one enemy, a group,
          // reach, hits against status), against the planner's own enemy and crowd.
          el('div', { class: 'pl-head' },
            el('span', { class: 'om-num' }, r.asIs ? '●' : String(i + (planner.results[0] && planner.results[0].asIs ? 0 : 1))),
            typeof itemPicture === 'function' ? itemPicture(r.weapon.uniqueName, 'm', '') : null,
            el('h3', {}, r.asIs ? 'Your build as it is: ' + r.weapon.name + (planner.start ? ' (' + planner.start.label + ')' : '') : r.weapon.name + (mine.has(r.weapon.uniqueName) ? ' (yours)' : '') + (r.edited ? ' (changed by you)' : '')),
            typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing((planner.rankBy === 'account' ? fa.fit : fg.fit) || 0, 10, { size: 64, digits: 1, label: 'fits what you asked for', colour: (planner.rankBy === 'account' ? fa : fg).ok ? 'var(--ok)' : 'var(--wait)' }) : null),
          el('div', { class: 'world-chips' }, ...P.plainVerdict(r).map(v => el('span', { class: 'world-task' }, v))),
          typeof PantheonCharts !== 'undefined' ? PantheonCharts.bars(P.SPOKES.filter(s => r.game[s] != null).map(s => ({ label: PLANNER_PLAIN_SPOKE[s], value: r.game[s], text: plannerScoreText(r.game[s]) + (prof.sliders && prof.sliders[s] != null ? ' · you want ' + prof.sliders[s] : '') })), { label: 'Scores out of 10 against the best in the game', max: 10 }) : null,
          (() => {
            const wp = r.measures && r.measures.weaponPower, rc = wp && wp.reach;
            const rec = rc && wiki && wiki.enemies ? wiki.enemies[planner.target] : null;
            if (!rec || typeof PantheonThoth === 'undefined' || !PantheonThoth.weaponGrades || typeof thothGradeTiles !== 'function') return '';
            const t = PantheonWeapon.scaleEnemy(rec, planner.level, planner.steelPath), hp = (Number(t.health) || 0) + (Number(t.shield) || 0);
            const g = PantheonThoth.weaponGrades({ hp, singleDps: rc.singleDps, crowdDps: rc.crowdDps, size: rc.size, targets: rc.targets, statusShare: wp.statusShare || 0 });
            return thothGradeTiles(Object.assign(g, { lines: [], splitUnknown: wp.statusShare == null }));
          })(),
          r.weapon.exalted && !r.weapon.exalted.plain ? el('p', { class: 'dim' }, plannerExaltedEnergy(r)) : '',
          plannerIncarnonNeed(r.weapon) ? el('p', { class: 'dim' }, el('b', {}, 'Incarnon: '), plannerIncarnonNeed(r.weapon)) : '',
          // A weapon that is not yours: how it is got (plan 20 item 15).
          !r.weapon.exalted && !mine.has(r.weapon.uniqueName) && plannerWhereFrom(r.weapon) ? el('p', { class: 'dim' }, el('b', {}, 'Getting it: '), plannerWhereFrom(r.weapon)) : '',
          // (The fit itself is the ring above; what is left here is the comparison with your own gear and any minimum missed.)
          hasAccountBests && planner.rankBy !== 'account' || fg.below.length ? el('p', {}, hasAccountBests && planner.rankBy !== 'account' ? 'Against your own best gear: ' + plannerScoreText(fa.fit) + '.' : '',
            fg.below.length ? el('span', {}, ' Below your minimum: ' + fg.below.map(b => PLANNER_PLAIN_SPOKE[b.spoke] + ' ' + plannerScoreText(b.score) + ', you asked for ' + b.floor).join('; ') + '.') : '') : '',
          plannerSensLine(r, sensView),
          r.changes && r.changes.length ? el('p', {}, el('b', {}, 'Changes to your build: '), r.changes.map(c => c.where + ': ' + (c.fromText || (c.from ? c.from.mod.name : 'empty')) + ' → ' + (c.toText || (c.to ? c.to.mod.name : 'empty'))).join('; ') + '.') : '',
          r.edited && (r.room < 0 || (r.conflicts || []).length) ? el('p', { role: 'status' }, el('b', {}, 'The game won\'t allow this: '), [r.room < 0 ? (-r.room) + ' capacity over' + (planner.forma ? ' even with Forma in every slot' : '') : '', ...(r.conflicts || [])].filter(Boolean).join('; ') + '. Worked out anyway.') : '',
          plannerBuildGrid(r),
          el('p', { class: 'dim' }, el('b', {}, 'Mods: '), slotsText || 'none', r.build.exilus ? ' · Exilus: ' + r.build.exilus.mod.name : '', r.build.arcane ? ' · Arcane: ' + r.build.arcane.mod.name + ' (' + r.build.arcane.rank + ')' : '',
            r.build.valence && r.build.valence.element ? ' · Bonus element: ' + plannerValenceText(r.build.valence) : ''),
          picked.length ? el('p', {}, el('b', {}, 'Incarnon evolutions: '), ...picked.map((pk, k) => el('span', { title: PantheonIncarnon.perkText(pk) }, (k ? ' · ' : '') + 'EVO' + pk.tier + ' ' + pk.name))) : '',
          st ? el('p', { class: 'dim' }, 'Damage per second on one enemy: normal ' + (st.base ? n0(st.base.singleDps) : '—') + ' · with Incarnon evolutions ' + (st.adapter ? n0(st.adapter.singleDps) : '—') + ' · in Incarnon form ' + (st.form ? n0(st.form.singleDps) : '—') + '.') : '',
          plannerFoldedLine(r),
          (() => {
            // Yours has a different bonus element (or a lower one): what the suggestion needs.
            const own = r.asIs ? null : plannerOwnedWeapon(r.weapon), v = r.build.valence;
            if (!own || !v || !v.element || !own.valence) return '';
            if (own.valence.element === v.element && own.valence.percent >= v.percent) return '';
            return el('p', { class: 'dim' }, el('b', {}, 'Bonus element: '), plannerValenceNeed(r.weapon, own.valence, v));
          })(),
          plannerSourcesLine(r),
          missing.length ? el('p', {}, el('b', {}, 'You don\'t have: '), missing.map(m => m.mod.name + (m.have == null ? '' : ' (yours is rank ' + m.have + ', this wants ' + m.rank + ')')).join(', '),
            ' ', goals.length && typeof postJson === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
              let n = 0;
              for (const it of goals) { try { await postJson('/api/goals/save', { id: ganeshaNewId(), item: PantheonGoals.plainId(it.uniqueName), count: 1 }); n++; } catch (e) { planner.message = 'Not saved: ' + e.message; } }
              if (typeof ganeshaGoals !== 'undefined') ganeshaGoals = null;
              planner.message = n + ' goal' + PantheonFormat.s(n) + ' added in Ganesha (what is missing: ' + goals.map(g => g.name).join(', ') + ').'; plannerRedraw();
            } }, 'Add them as Ganesha goals') : '') : '',
          why && !why.findings.length && !(why.pairs || []).length ? el('p', { class: 'dim' }, 'No conflicts or special combos found in this build.')
          : why ? el('ul', {}, ...(why.pairs || []).slice(0, 4).map(p => el('li', {}, el('b', {}, (p.kind === 'lift' ? '✓ ' : '! ') + p.a + ' + ' + p.b + ' ×' + p.factor.toFixed(2) + '. '), p.why || 'Measured.')), ...why.findings.map(f => el('li', {}, el('b', {}, ({ bad: '✗', warn: '!', good: '✓', info: 'i' })[f.level] + ' ' + f.title + '. '), f.why)))
            : el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { planner.why[i] = plannerWhy(idx, r); plannerRedraw(); } }, 'Combos and conflicts in this build'),
          el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { r.editing = !r.editing; plannerRedraw(); } }, r.editing ? 'Done changing' : 'Change this build'), ' ',
            // An exalted weapon's build goes on its Warframe in Hephaestus's Warframe tab (it has no bench of its own).
            r.weapon.exalted ? (typeof frameForgePick === 'function' && r.weapon.exalted.frame ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { if (!plannerToFrameTab(r)) { planner.message = 'The game data has no ' + r.weapon.exalted.frame + ', so the build could not be opened.'; plannerRedraw(); } } }, 'Put it on ' + r.weapon.exalted.frame + ' in Hephaestus') : '')
            // (Wave G [53]) A beast's claws go on the beast in Hephaestus's Companion tab (they are saved with its build).
            : r.weapon.claws ? (typeof companionBench !== 'undefined' && companionBench.openClaws ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
              if (companionBench.openClaws(r.weapon.uniqueName, r.build, 'A planner build of ' + r.weapon.name + '.')) { if (typeof forgeOpenTab !== 'undefined') forgeOpenTab = 'companion'; show('hephaestus'); }
              else { planner.message = 'The beast is not in the game data, so the build could not be opened.'; plannerRedraw(); } } }, 'Put it on the beast in Hephaestus') : '')
            : typeof postJson === 'function' && typeof newBuildId === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => plannerSave(r) }, 'Save in Hephaestus') : ''),
          r.editing ? plannerEditor(idx, r, i) : '',
          maths)));
      kids.push(card);
    });
    kids.push(el('p', { class: 'dim' }, 'Scores are out of 10: 10 is the best Pantheon found in the game for that thing. These are the best builds Pantheon found, not a promise that nothing better exists.'),
      el('details', {}, el('summary', {}, 'How the planner works'), el('p', { class: 'dim' }, 'Each suggestion is the best Pantheon found, not the best possible. 10 on a spoke is the best found for that spoke alone on any ' + PLANNER_SLOTS[planner.slot].toLowerCase() + ' with every mod at its top rank (the game), or on your own weapons with your own mods at the ranks you own (your account); those bests are kept until the game data, the target or the scoring changes. Then every weapon that may be suggested (' + (planner.mrOnly && plannerMr() != null ? 'those your mastery rank allows, or you own' : 'any a Warframe can carry') + ') gets a quick search for your profile, and the best five a wider one. Scores are 0-10 on a log scale: 10 at the best, ' + (Math.round(100 / sc.doublings) / 10) + ' less for each halving. A weapon cannot fill Ability damage, Support or Utility, so those spokes are left out of its fit. The top ' + PLANNER_SENS_TOP + ' are worked out again with each guessed setting (the crowd, headshots, wide beams, combo, slams, the Incarnon share you set, the crowd-control ceiling) at half and at double, against the same bests and with no new search. A build one change away from a shown one is folded under it' + (planner.weaponId ? '' : ', and at most two builds of a weapon are shown') + '. Each card lists where its numbers come from: DE\'s export, the wiki (with the page), hand rules read from a page, and estimates (⚑).')));
  }
  return wrap();
}

// Plan 22 rule 2: the weapon planner back to "any weapon", with nothing held and no suggestions.
function plannerClear() {
  Object.assign(planner, { weaponId: '', exAttack: 0, exRank: null, anchorMods: [], anchorArcane: '', start: null, results: null, message: '' });
  plannerRedraw();
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'planner-weapon', page: 'omoikane', label: 'Omoikane: the weapon planner\'s weapon and held mods',
  picked: () => !!(planner.weaponId || (planner.anchorMods || []).length || planner.anchorArcane || planner.start),
  clear: plannerClear,
  pick: async () => {
    show('omoikane');
    await new Promise(r => setTimeout(r, 300));
    clearSweepTab(/Weapon planner/i);
    const w = buildForgeIndex().weapons.find(x => x.productCategory === planner.slot);
    planner.weaponId = w.uniqueName;
    plannerRedraw();
  }
});
