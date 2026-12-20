// Lachesis: the movement trail of the last mission (plan 55, phase 3). While the setting "Movement trail on the map"
// is on, the helper keeps each mission's trail on this PC as a small picture (each level a panel: the game's map as
// grey outlines, the path in white, green where it starts and red where it ends) and its numbers (time moving,
// standing still and with no fix, and the distance on the map). Here: a "Movement" row on the last mission's card,
// when a trail was kept for it (/api/trails?near= pairs it by the mission's start).
const lachesisTrailCache = {};   // mission start (ms) -> { row, picture } once asked (null while asking)
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { for (const k of Object.keys(lachesisTrailCache)) delete lachesisTrailCache[k]; });   // (2026-12-19, step 2e) the trails are the account's

function lachesisTrailSpan(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60), r = s % 60;
  return m + ' min' + (r ? ' ' + r + ' s' : '');
}

// The numbers as one line of text.
function lachesisTrailText(t) {
  const parts = ['moving ' + lachesisTrailSpan(t.movingS), 'standing still ' + lachesisTrailSpan(t.stillS)];
  if (t.lostS) parts.push('map not seen or place lost ' + lachesisTrailSpan(t.lostS));
  if (t.levels > 1) parts.push(t.levels + ' levels');
  parts.push((Number(t.distance) || 0).toLocaleString(PantheonFormat.locale()) + ' map units walked');
  return parts.join(' · ');
}

// ['Movement', element] for the last mission's card, or null when no trail was kept for it.
function lachesisTrailRow(mission) {
  const at = mission && Number(mission.startedAt);
  if (!at) return null;
  const known = lachesisTrailCache[at];
  if (known === undefined) {
    lachesisTrailCache[at] = null;
    (async () => {
      let row = null, picture = null;
      try { row = (await api('/api/trails?near=' + at)).trail || null; } catch (e) { row = null; }
      if (row && row.picture) { try { picture = (await api('/api/trails/picture?at=' + row.startedAt)).picture || null; } catch (e) { picture = null; } }
      lachesisTrailCache[at] = { row, picture };
      if (row && typeof show === 'function' && typeof current !== 'undefined' && current === 'lachesis') show('lachesis');
    })();
    return null;
  }
  if (!known || !known.row) return null;
  const t = known.row;
  return ['Movement', el('div', { class: 'lach-trail' },
    known.picture ? el('img', { src: known.picture, alt: 'Where you went in this mission, on the game\'s map', class: 'lach-trail-picture' }) : null,
    el('div', { class: 'dim' }, lachesisTrailText(t)))];
}
