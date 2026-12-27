// The three missions of a Deep or Temporal Archimedea, an Archon Hunt or a sortie shown as one group (2026-12-26, the
// owner: "track all three missions together as a group of missions, each with their own stats still"): a card on
// Lachesis's and Heimdall's Last mission, and a heading over the three in Lachesis's Missions list.
// The working-out is app/js/engine/mission-groups.js; this file only words it. It asks for nothing and sends nothing.
'use strict';

// One working-out, until the missions are read again.
const missionGroupsKept = { of: null, list: [], byId: new Map() };
function missionGroups() {
  if (typeof PantheonMissionGroups === 'undefined') return missionGroupsKept;
  if (missionGroupsKept.of !== accountMissions) { missionGroupsKept.of = accountMissions; missionGroupsKept.list = PantheonMissionGroups.groups(accountMissions); missionGroupsKept.byId = PantheonMissionGroups.indexOf(missionGroupsKept.list); }
  return missionGroupsKept;
}

// "3 of 3 done", "1 of 3 done, then lost".
function missionGroupState(g) { return g.done + ' of ' + g.of + ' done' + (g.state === 'lost' ? ', then lost' : ''); }
// A sum with how many of the missions it is from, when not all; '' when from none.
function missionGroupSum(s, count, word) {
  if (s.n === null) return '';
  return (s.about ? '~' : '') + word(s.n) + (s.known < count ? ' (from ' + s.known + ' of ' + count + ')' : '');
}
// The group's sums as short texts: time, kills, downs, credits, standing. Those nobody knows are left out.
function missionGroupFigures(g) {
  const F = PantheonFormat, s = PantheonMissionGroups.sums(g, missionFight), t = (x, w) => missionGroupSum(x, s.count, w);
  return [t(s.time, missionClock) && t(s.time, missionClock) + ' in all', t(s.kills, n => F.plural(n, 'kill')), t(Object.assign({}, s.downs, { about: false }), n => (s.downs.about ? 'at least ' : '') + F.plural(n, 'down')),
    t(s.credits, n => F.num(n) + ' credits'), t(s.standing, n => F.num(n) + ' standing')].filter(Boolean);
}
function missionGroupType(g, m) {
  const code = { deep: 'CT_LAB', temporal: 'CT_HEX' }[g.kind], known = code && typeof PantheonArchimedea !== 'undefined' ? PantheonArchimedea.modeName(code, m.missionType) : null;
  return known && !known.guessed ? known.name : missionTypeLabel(m.missionType) || 'Mission';
}
// A mission's kills and downs as words; unknown ones say so (say: the card's) or are left out (the list's).
function missionGroupFight(m, say) {
  const F = PantheonFormat, f = missionFight(m);
  return [f.kills === null ? (say ? 'Kills not known' : '') : (f.killsAbout ? '~' : '') + F.plural(f.kills, 'kill'), f.downs === null ? (say ? 'downs not known' : '') : (f.downsAtLeast ? 'at least ' : '') + F.plural(f.downs, 'down')].filter(Boolean).join(' \u00b7 ');
}
// The line under a mission's time in the list: its place in the group, when known, and its kills and downs.
function missionGroupStep(g, m) {
  const s = g.steps.find(x => x.tries.some(t => t.id === m.id));
  return [s && s.n ? s.n + ' of ' + g.of : '', missionGroupFight(m, false)].filter(Boolean).join(' \u00b7 ');
}

// The group's card: a line of sums and a tile for each of its three missions. shown: the mission whose own card stands
// above it. null for a mission of no group.
function missionGroupCard(shown) {
  const g = shown ? missionGroups().byId.get(shown.id) : null;
  if (!g) return null;
  const F = PantheonFormat, tiles = g.steps.map(step => {
    const m = step.mission, lv = m.enemyLevels || {}, more = step.tries.length - 1;
    const ms = m.inMissionMs > 0 ? m.inMissionMs : m.durationMs;
    return el('section', { class: 'hero-card mission-step' + (m.id === shown.id ? ' mission-step-now' : ''), 'data-mission-step': step.n || '' },
      el('div', { class: 'hero-kicker' }, (step.n ? 'Mission ' + step.n + ' of ' + g.of : 'One of ' + g.of) + (m.id === shown.id ? ' \u00b7 shown above' : '')),
      el('strong', {}, missionGroupType(g, m)),
      el('div', { class: 'hero-sub' }, [missionPlace(m), lv.min != null ? 'level ' + lv.min + '\u2013' + lv.max : ''].filter(Boolean).join(' \u00b7 ')),
      el('div', { class: 'hero-sub' }, [lachesisOutcome(m.outcome), ms > 0 ? missionClock(ms) : ''].filter(Boolean).join(' \u00b7 ')),
      el('div', { class: 'hero-sub' }, missionGroupFight(m, true)),
      m.creditsReward ? el('div', { class: 'hero-sub' }, F.num(m.creditsReward) + ' credits') : null,
      more ? el('div', { class: 'hero-sub' }, 'After ' + F.plural(more, 'earlier try', 'earlier tries')) : null);
  });
  const e = PantheonMissionGroups.earned(g), count = g.missions.length, gained = e.known ? changeLines(e.changes, 12).gained : [];
  const missing = g.of - g.steps.length;
  return el('div', { class: 'mission-group', role: 'group', 'aria-label': g.title },
    el('h3', {}, g.title, ' ', el('span', { class: 'dim' }, missionGroupState(g))),
    el('p', {}, 'Together: ' + missionGroupFigures(g).join(' \u00b7 ')),
    el('div', { class: 'hero' }, ...tiles),
    e.known ? el('p', {}, 'Earned' + (e.known < count ? ' (in ' + e.known + ' of ' + F.plural(count, 'mission') + ')' : '') + ': ', gained.length ? changeChips(gained, 12) : 'nothing') : null,
    missing > 0 && g.state !== 'lost' ? el('p', { class: 'dim' }, F.plural(missing, 'mission') + ' of the ' + g.of + ' not played yet or not recorded.') : null,
    g.inferred ? el('p', { class: 'dim' }, 'Recorded before Pantheon kept what the game says belongs together, so these were matched by their time and place.') : null);
}

// The heading over a group's missions in the Missions list. here: those of them the list shows; columns: its width.
function missionGroupHeading(g, here, columns) {
  return el('tr', { class: 'mission-group-row', 'data-mission-group': g.key }, el('th', { colspan: String(columns), scope: 'rowgroup' }, el('strong', {}, g.title), ' \u00b7 ' + [missionGroupState(g)].concat(missionGroupFigures(g)).join(' \u00b7 '),
    here.length < g.missions.length ? ' \u00b7 ' + here.length + ' of its ' + g.missions.length + ' missions match the filters' : ''));
}
