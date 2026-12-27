// Mitra: goal help and shared farming (social step 3, piece 11; plan 60-social/25 sections 2 and 3). Asked by the lead
// on 2026-12-20: "11 goal help with shared farming". My "Goals" part (the Sharing tab, nobody by default) holds what my
// open goals still miss, from the same plan Ganesha shows; help.js publishes it when it changes. With friends' parts
// (kept by help.js) this PC works out how I can help each friend (a spare to trade them, a spare that cannot be traded so
// we farm together, a relic of mine that gives it, where it drops) and where two or more of us can farm together. Shown
// on a goal in Ganesha first (friends who miss the same part; friends' relics that give it), then on the Help tab.
'use strict';

HELP_KINDS.add('goals');
const helpGoals = { names: null, namesOf: null };
// My plan, as Ganesha and Cephalon make it; null until the account, the recipes and the goals are read.
function helpGoalsPlan() {
  try {
    if (typeof account === 'undefined' || !account || typeof gameFiles === 'undefined' || !gameFiles || !gameFiles.ExportRecipes || typeof ganeshaGoals === 'undefined' || !ganeshaGoals) return null;
    const active = ganeshaGoals.filter(g => !g.done), index = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []);
    const gathered = id => { const row = catalogueById && catalogueById.get(id); return !!(row && row.category === 'Resource' && typeof dropIndex !== 'undefined' && dropIndex && PantheonDrops.sourcesFor(dropIndex, row.name).length); };
    const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
    return PantheonGoals.plan(active, index, account, { gathered, masteryOf, bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined, comesWith: typeof ganeshaComesWith === 'function' ? ganeshaComesWith : undefined });
  } catch (e) { return null; }
}
function helpNameOf(id) {
  const row = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById.get(id) : null;
  return row && row.name ? row.name : (typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(id) : String(id).split('/').pop());
}
// A name back to its id (this PC's catalogue), case ignored; kept while the catalogue is the same.
function helpIdOfName(name) {
  const cat = typeof catalogueById !== 'undefined' ? catalogueById : null;
  if (!cat) return null;
  if (helpGoals.namesOf !== cat) {
    helpGoals.names = new Map();
    for (const [id, r] of cat) if (r && r.name && !/^Enemy\b/.test(String(r.category || '')) && !helpGoals.names.has(r.name.toLowerCase())) helpGoals.names.set(r.name.toLowerCase(), id);
    helpGoals.namesOf = cat;
  }
  return helpGoals.names.get(String(name || '').toLowerCase()) || null;
}
HELP_MAKERS.goals = async () => {
  const plan = helpGoalsPlan();
  return plan ? { kind: 'goals', data: PantheonHelpGoals.mine(plan.goals, helpNameOf, Date.now()) } : null;
};
const helpGoalFriends = () => helpFriendsWith('goals', PantheonHelpGoals.clean);
// What my own goals use of a thing (held copies counted into a goal), to offer only what is left.
function helpGoalsUse(plan) {
  const use = new Map();
  for (const g of (plan && plan.goals) || []) if (g.tree) for (const r of PantheonGoals.rows(g.tree)) if (r.node.have > 0) use.set(r.node.id, (use.get(r.node.id) || 0) + r.node.have);
  return use;
}
// How many of a thing I can do without: held, less what my goals use, less one kept of a mod or of a Prime part whose
// set I have not mastered.
function helpSpareOf(id, use) {
  if (!id || typeof account === 'undefined' || !account) return 0;
  const held = PantheonProgress.ownedCount(account, id), name = helpNameOf(id);
  if (typeof tradeKeptName === 'function' && tradeKeptName(name)) return 0;   // (2026-12-25) on Settings > Things to keep
  const set = typeof PantheonRelics !== 'undefined' ? PantheonRelics.setOf(name) : null;
  const mastered = set && (account.arsenal || []).some(a => a.mastered && a.name === set);
  const keep = /\/Upgrades\//.test(id) || (set && !mastered) ? 1 : 0;
  return Math.max(0, held - (use.get(id) || 0) - keep);
}
// (2026-12-20) The wiki's trade flags from Ebisu's shop table, once it is read (asked for here when it is not yet);
// null until then, and the rule alone decides.
const helpFlags = { of: null, flags: null };
function helpTradeFlags() {
  if (typeof ebisuShops === 'undefined') return null;
  if (!ebisuShops) { if (typeof ebisuWantShops === 'function') { try { ebisuWantShops(); } catch (e) { /* the rule alone */ } } return null; }
  if (helpFlags.of !== ebisuShops) { helpFlags.flags = PantheonHelpGoals.tradeFlags(ebisuShops); helpFlags.of = ebisuShops; }
  return helpFlags.flags;
}
const helpTradable = (id, name) => PantheonHelpGoals.tradable(id, name, helpTradeFlags());
// The sources of a part by name (the drop tables on this PC).
const helpSourcesOf = name => (typeof dropIndex !== 'undefined' && dropIndex ? PantheonDrops.sourcesFor(dropIndex, name) : []);
// My relics (held) that give a part.
function helpRelicsGiving(part) {
  const mine = typeof helpRelicsMine === 'function' ? helpRelicsMine() : null, k = String(part).toLowerCase();
  return mine ? [...new Set(mine.owned.map(o => o.relic))].filter(r => helpRewardsOf(r).some(x => x.toLowerCase() === k)) : [];
}
function helpWayText(w, friend, part) {
  if (w.kind === 'give') return 'you have ' + w.n + ' spare to trade';
  if (w.kind === 'together') return 'you have a spare, but it cannot be traded: farm it together';
  if (w.kind === 'relic') return 'your relics give it: ' + w.relics.join(', ');
  return 'drops at ' + w.where.map(p => p.where + (p.rotation ? ' (' + PantheonHelpGoals.rotationText(p.rotation) + ')' : '')).join('; ');
}

// The line on a goal in Ganesha: friends who miss the same parts, and friends' relics that give them.
// missing: the goal's [{ id, count }].
function helpGoalLine(missing) {
  if (social.state !== 'ready' || !social.vault || !Array.isArray(missing) || !missing.length) return null;
  const friends = helpGoalFriends(), relicFriends = typeof helpRelicFriends === 'function' ? helpRelicFriends() : [], bits = [];
  for (const m of missing.slice(0, 20)) {
    const part = helpNameOf(m.id), same = PantheonHelpGoals.sameNeed(part, friends);
    if (same.length) bits.push(same.map(f => f.name).join(', ') + ' also ' + PantheonFormat.word(same.length, 'needs', 'need') + ' ' + part + ': farm it together');
    const has = relicFriends.filter(f => f.data.owned.some(o => helpRewardsOf(o.relic).some(x => x.toLowerCase() === part.toLowerCase())));
    const spare = typeof helpGoalSpares === 'function' ? helpGoalSpares(part) : [];   // (piece 12, help-trades.js) friends' tradeables
    if (spare.length) bits.unshift(spare.map(f => f.name).join(', ') + ' ' + PantheonFormat.word(spare.length, 'has', 'have') + ' a spare ' + part);
    if (has.length) bits.push(has.map(f => f.name).join(', ') + ' ' + PantheonFormat.word(has.length, 'has', 'have') + ' a relic with ' + part);
  }
  if (!bits.length) return null;
  return el('p', { class: 'dim goal-friends', title: 'From their Pantheon' }, 'Friends: ' + bits.slice(0, 4).join(' · ') + (bits.length > 4 ? ' · and ' + (bits.length - 4) + ' more on Mitra\'s Help tab' : '') + '.');
}

// Mitra's Help tab: goal help for each friend, then where to farm together.
function helpGoalsSection() {
  const G = PantheonHelpGoals, friends = helpGoalFriends(), status = el('p', { class: 'share-status', role: 'status' });
  const head = el('h2', {}, 'Goals with friends');
  if (!friends.length) return el('section', { class: 'section' }, head, el('p', { class: 'dim' }, 'When friends give you their "Goals" part (on their Sharing tab), Pantheon shows here how you can help with what they still miss, and where you can farm together.'));
  const plan = helpGoalsPlan(), use = helpGoalsUse(plan);
  const opts = {
    spare: part => helpSpareOf(helpIdOfName(part), use),
    tradable: part => helpTradable(helpIdOfName(part), part),
    relicsFor: helpRelicsGiving,
    sourcesOf: helpSourcesOf
  };
  const lists = friends.map(f => {
    const rows = G.helpFor(f, opts).filter(x => x.ways.length).slice(0, 12);
    if (!rows.length) return null;
    return el('div', {}, el('h3', { class: 'no-names' }, f.name),
      el('ul', { class: 'plain' }, ...rows.map(x => el('li', {}, el('b', {}, x.part), ' x' + x.n + ' for ' + x.item + ': ', x.ways.map(w => helpWayText(w, f, x.part)).join('; '),
        x.ways.some(w => w.kind === 'give') ? helpCopyButton('/w ' + f.name + ' Hi! I have ' + x.part + ' for your ' + x.item + ' goal', 'Copy /w', status) : null))));
  }).filter(Boolean);
  const mineData = plan ? G.mine(plan.goals, helpNameOf, 0) : null;
  const together = G.farming((mineData ? [{ id: 'me', name: 'You', data: mineData }] : []).concat(friends), helpSourcesOf).slice(0, 10);
  return el('section', { class: 'section' }, head,
    el('p', { class: 'dim' }, 'From their Pantheon: the goals ' + PantheonFormat.plural(friends.length, 'friend shares', 'friends share') + ' with you. A spare is what you hold beyond what your own goals use (one of a mod or of an unmastered set\'s part is kept).'),
    lists.length ? el('div', {}, ...lists) : el('p', { class: 'dim' }, 'Nothing you hold or know of helps with their goals yet.'),
    el('h3', {}, 'Farm together'),
    together.length ? el('ul', { class: 'plain' }, ...together.map(t => el('li', {}, el('b', {}, t.where), ' (' + t.kind + '): ',
      t.people.map(p => p.name + ' (' + p.parts.map(x => x.part + (x.rotation ? ', ' + G.rotationText(x.rotation) : '')).join('; ') + ')').join(' · '),
      helpCopyButton(PantheonHelpRelics.inviteLines(t.people.filter(p => p.id !== 'me').map(p => p.name)).join('\n'), 'Copy /invite lines', status))))
      : el('p', { class: 'dim' }, 'No place where two of you need something yet.'),
    status);
}
help.sections.push(helpGoalsSection);
