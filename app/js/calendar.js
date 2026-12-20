// The 1999 calendar on Kairos's "1999 calendar" tab (s57; the owner: "track 1999 calendar progress ... in the style
// the game has it" and "as precise and as close to the real deal as possible: menu animations and transitions,
// colors, all of it"). A copy of the Pom-2's Calendar window, laid out on the game's own 1440 x 1080 window as measured
// on full-resolution captures of the running game (2026-12-04; design notes: pantheon-notes/design/1999-calendar-in-
// game.md) and scaled to the page. Its pictures are cut from those captures (app/img/calendar, sources.json).
// As in the game nothing slides or fades: a month, a day or a hover swaps at once; the season sprites step through
// four poses a second apart.
// Reads: PantheonCalendar (the season worked out), Kairos's world view (kairosWorld.world.calendar), the account's
// calendar facts (account.kairos.calendar) and app/data/wiki/calendar.json (names). Uses dom.js's el() and pictures.js.
'use strict';

const calendarState = { names: null, asked: false, month: null, selected: undefined, overrides: false, closed: false, settings: false };   // closed: the window is shut, the Pom-2's desktop shows; overrides: the Overrides window is open
const CAL_IMG = '/img/calendar/';

function calendarLoadNames() {
  if (calendarState.asked) return;
  calendarState.asked = true;
  fetch('/data/wiki/calendar.json').then(r => (r.ok ? r.json() : null)).then(j => { calendarState.names = (j && j.data) || {}; if (typeof kairosRedraw === 'function') kairosRedraw(); })
    .catch(() => { calendarState.names = {}; });
}

// What the game shows with each To Do, read in the running game: its emblem (cut from the capture; in colour only
// where the task was the current one when captured, else grey as a preview shows it). Keyed by the task without its
// difficulty. The emblem is the same in every season. A task not seen yet goes without an emblem.
const CAL_TODO_SEEN = {
  CalendarKillTechrotEnemiesWithAbilities: { colour: true }, CalendarKillTechrotEnemies: { colour: true },
  CalendarDestroyProps: {}, CalendarKillScaldraEnemiesWithAbilities: {}, CalendarKillScaldraEnemiesWithMelee: {}, CalendarKillScaldraEnemies: {},
  CalendarKillEximus: {}, CalendarKillEnemies: {}, CalendarKillTechrotEnemiesWithMelee: {}
};
// (s58) The Hex member who speaks and the line, per season: they change from season to season for the same task
// (Purge the Infection: Quincy in Summer, Amir in Autumn), so they are kept per season as read in the game (Summer
// 1999 on 2026-12-04, Autumn 1999 on 2026-12-08, both year 25). A season not seen yet shows no line.
const CAL_TODO_LINES = {
  Summer: {
    CalendarKillTechrotEnemiesWithAbilities: ['Eleanor', 'They have no idea what\'s in store for them...'],
    CalendarKillTechrotEnemies: ['Quincy', 'Do it fast, do it smart.'],
    CalendarDestroyProps: ['Lettie', 'I only got so many supplies, so don\'t get yourself hurt, ¿sí?'],
    CalendarKillScaldraEnemiesWithAbilities: ['Lettie', 'Hey Babas, just try to come back in one piece, that\'s all I ask.'],
    CalendarKillScaldraEnemiesWithMelee: ['Quincy', 'Get in, get it done, get out.'],
    CalendarKillScaldraEnemies: ['Amir', 'The question is, why WOULDN\'T you want to do this?']
  },
  Autumn: {
    CalendarKillTechrotEnemies: ['Amir', 'Challenges are fun and stimulating!'],
    CalendarDestroyProps: ['Aoi', 'Go on, show the rest of us how it\'s done!'],
    CalendarKillEximus: ['Eleanor', 'They have no idea what\'s in store for them...'],
    CalendarKillTechrotEnemiesWithAbilities: ['Eleanor', 'Oh, I think you\'re going to enjoy this.'],
    CalendarKillEnemies: ['Quincy', 'Do it fast, do it smart.'],
    CalendarKillTechrotEnemiesWithMelee: ['Arthur', 'Don\'t take on anything you can\'t handle.']
  }
};
function calendarTodoLine(season, code) {
  const s = CAL_TODO_LINES[season] || null, l = s ? s[calendarBase(code)] : null;
  return l ? { speaker: l[0], line: l[1] } : null;
}
// The Hex members in the order the game's row of counts lists them, with the portraits cut from the captures.
const CAL_HEX = ['Arthur', 'Eleanor', 'Lettie', 'Amir', 'Aoi', 'Quincy'];
function calendarPortrait(name, cls) {
  const n = String(name || '');
  if (CAL_HEX.includes(n)) return el('img', { class: cls || '', src: pictureStamp(CAL_IMG + 'hex-' + n.toLowerCase() + '.png'), alt: n });
  return el('span', { class: (cls || '') + ' cal-initial', 'aria-hidden': 'true' }, n.charAt(0) || '?');
}
function calendarImg(name, cls, alt) { return el('img', { class: cls || '', src: pictureStamp(CAL_IMG + name + '.png'), alt: alt || '', decoding: 'async' }); }

// "1999" in the game's blocky digits (Pantheon's drawing of them: 6 x 8 cells, 3.5 x 4.5 px each, as tall and narrow as the game's).
const CAL_DIGITS = { 1: ['XXXX..', '..XX..', '..XX..', '..XX..', '..XX..', '..XX..', '..XX..', 'XXXXXX'],
  9: ['XXXXXX', 'XX..XX', 'XX..XX', 'XXXXXX', '....XX', '....XX', '....XX', 'XXXXXX'] };
function calendarYear() {
  let rects = '';
  '1999'.split('').forEach((d, i) => CAL_DIGITS[d].forEach((row, y) => row.split('').forEach((c, x) => { if (c === 'X') rects += '<rect x="' + (i * 7 + x) + '" y="' + y + '" width="1.02" height="1.02"/>'; })));
  const span = el('span', { class: 'cal-year', 'aria-hidden': 'true' });
  span.innerHTML = '<svg viewBox="0 0 27 8" width="95" height="36" preserveAspectRatio="none" fill="#262626" shape-rendering="crispEdges">' + rects + '</svg>';
  return span;
}

// A To Do's words with its count in blue, as the game writes them: "Kill 0/100 Techrot with Abilities".
function calendarTaskLine(t, withCount, cls) {
  if (!t || !t.target || !withCount || t.count == null) return el('div', { class: cls }, t ? t.task : '');
  const m = /(\d[\d,]*)/.exec(t.task);
  return el('div', { class: cls }, t.task.slice(0, m.index), el('span', { class: 'cal-count' }, t.count.toLocaleString(PantheonFormat.locale()) + '/' + t.target.toLocaleString(PantheonFormat.locale())), t.task.slice(m.index + m[0].length));
}
const calendarBase = code => String(code || '').replace(/(Easy|Medium|Hard)$/, '');

// (s57, the owner: "look at some of the reward icons") Prizes the game's item lists lack: the calendar's own packs,
// whose names, words and pictures were read from the game's prize tiles and their tooltips (Summer 1999, year 25).
// Keyed by the last part of the prize's path. Every other prize is named and pictured from DE's item lists.
const CAL_PRIZE_SEEN = {
  CalendarMajorArtifactPack: { name: 'Arcane Enhancements: Double Pack', words: 'Receive two Arcanes to install on your gear.' },
  CalendarArtifactPack: { name: 'Arcane Enhancements', words: 'Receive an Arcane to install on your gear.' },
  CalendarKuvaBundleSmall: { name: '2000 x Kuva', wordsOf: '/Lotus/Types/Items/MiscItems/Kuva' },
  CircuitSilverSteelPathFusionBundle: { name: '6,000 Endo', words: 'Consumed in the fusion process to power up existing Mods.' }
};
// An item's description from the game data, when it is loaded (the tooltip's text); '' without it.
function calendarWords(id) {
  try { const row = typeof catalogueById !== 'undefined' && catalogueById ? PantheonWatch.rowOf(catalogueById, id) : null; return row && row.entry && typeof row.entry.description === 'string' ? row.entry.description.replace(/<[^>]*>/g, '').trim() : ''; }
  catch (e) { return ''; }
}
// A prize tile as the game draws it: the item's picture on a raised tile (a blueprint on its blue grid), pale yellow
// when pointed at, and the game's tooltip (a grey-green title strip with a gift, the item's words under it).
function calendarPrizeTile(p) {
  const code = String(p.path || '').split('/').pop(), seen = CAL_PRIZE_SEEN[code] || null, id = PantheonWatch.plainId(p.path);
  const name = seen ? seen.name : p.name, words = seen ? (seen.words || calendarWords(seen.wordsOf)) : calendarWords(id);
  const pic = seen ? calendarImg('prize-' + code, 'cal-prize-pic', name) : typeof itemPicture === 'function' ? itemPicture(id, 'l', name) : el('span', {}, name);
  return el('div', { class: 'pom-raised cal-prize' + (p.wanted ? ' wanted' : '') + (/blueprint/i.test(name) ? ' blueprint' : ''), tabindex: '0', 'aria-label': name + (p.wanted ? ' (a goal needs it)' : '') },
    pic,
    el('div', { class: 'cal-tip', role: 'tooltip' }, el('div', { class: 'cal-tip-title' }, calendarImg('icon-prize', 'cal-tip-pic'), el('span', {}, name)),
      words || p.wanted ? el('div', { class: 'cal-tip-words' }, words, p.wanted ? el('div', { class: 'cal-tip-goal' }, 'A goal of yours needs it.') : null) : null));
}

// Appends what is there: a null child would be written out as the word "null".
function calendarAppend(node, ...kids) { node.append(...kids.filter(k => k != null && k !== false)); }

// (s57, seen in the running game on September 30, 1999 with all of Summer done) The finished season's right panel: rows
// of the NEXT season's sprites over and under its name, the time left, "TO DO LIST COMPLETE!" and the season's two
// lines. Only Autumn's sprites and lines have been seen; another season shows its name, the time and the first line.
const CAL_NEXT_SEEN = { Autumn: { sprites: 'autumn', lines: ['The days are getting shorter.', 'Get ready for Fall.'] } };
function calendarNextSeason(c) {
  const name = c.next || '', seen = CAL_NEXT_SEEN[name] || null;
  const left = c.left ? PantheonKairos.span(c.left).replace(/(\d)[\s ]+([dhm])/g, '$1$2') : '—';
  return [
    seen ? el('div', { class: 'cal-next-deco top cal-next-' + seen.sprites, 'aria-hidden': 'true' }) : null,
    el('div', { class: 'cal-next-name' }, name.toUpperCase()),
    el('div', { class: 'cal-next-left' }, calendarImg('icon-clock'), left),
    el('div', { class: 'cal-next-done' }, 'To Do list complete!'),
    seen ? el('div', { class: 'cal-next-line' }, seen.lines[0]) : null,
    seen ? el('div', { class: 'cal-next-ready' }, seen.lines[1]) : null,
    seen ? el('div', { class: 'cal-next-deco bottom cal-next-' + seen.sprites, 'aria-hidden': 'true' }) : null];
}

// (s57, seen in the running game, 2026-12-05) The Overrides window that the Calendar's OVERRIDES button opens over it:
// the six members' counts and the total, the overrides taken in two lists (HEX BOOST, HEX FACTOR), and under them the
// one pointed at (a big portrait, its name and effect) or "HOVER OVER A HEX TO VIEW DETAILS". It opens and closes at
// once. The big portraits are cut from the game where seen (Eleanor, Lettie); the others are the small ones, enlarged.
const CAL_BIG_SEEN = ['Eleanor', 'Lettie'];
function calendarOverridesWindow(c, redraw) {
  const detail = el('div', { class: 'ovw-detail' });
  const hint = () => { detail.replaceChildren(el('div', { class: 'ovw-hint' }, 'HOVER OVER A HEX TO VIEW DETAILS')); };
  const show = o => detail.replaceChildren(
    CAL_HEX.includes(o.member) ? el('img', { class: 'ovw-big', alt: '', src: pictureStamp(CAL_IMG + (CAL_BIG_SEEN.includes(o.member) ? 'hex-big-' : 'hex-') + o.member.toLowerCase() + '.png') }) : calendarPortrait(o.member, 'ovw-big'),
    el('div', { class: 'ovw-detail-name' }, o.name.toUpperCase(), calendarImg('icon-override-card')),
    el('div', { class: 'ovw-detail-effect' }, o.effect || ''));
  hint();
  const row = o => el('div', { class: 'ovw-row', tabindex: '0', 'aria-label': o.name + (o.effect ? ': ' + o.effect : ''),
    onmouseenter: () => show(o), onfocus: () => show(o), onmouseleave: hint, onblur: hint },
    calendarPortrait(o.member, 'ovw-pic'), el('span', { class: 'ovw-name' }, o.name));
  const list = (title, kind) => el('div', { class: 'ovw-col ovw-' + kind },
    el('div', { class: 'ovw-head' }, title, calendarImg('icon-override-card')),
    el('div', { class: 'ovw-list' }, ...c.overridesTaken.filter(o => (o.kind || 'boost') === kind).map(row)));
  return el('div', { class: 'ovw', role: 'dialog', 'aria-label': 'Overrides', onkeydown: calendarEscape('overrides', redraw) },
    el('div', { class: 'ovw-bar' }, calendarImg('overrides-title-icons', 'ovw-bar-pic'), el('span', {}, 'Overrides'),
      el('button', { class: 'pom-close', type: 'button', 'aria-label': 'Close the overrides', onclick: () => calendarWindowClose('overrides', redraw) })),
    el('div', { class: 'ovw-counts' }, ...CAL_HEX.map(m => el('span', { title: m }, calendarPortrait(m, 'ovw-count-pic'), el('b', {}, String(c.perMember[m] || 0)))),
      el('span', { class: 'ovw-total' }, 'Total: ', el('b', {}, String(c.overridesTaken.length)))),
    el('div', { class: 'ovw-rule', style: 'top:85px' }),
    list('HEX BOOST', 'boost'), list('HEX FACTOR', 'factor'),
    el('div', { class: 'ovw-rule', style: 'top:547px' }),
    detail);
}

function calendarPanel(c, day) {
  const inner = el('div', { class: 'cal-panel-in' });
  const box = el('div', { class: 'pom-sunken cal-panel' }, inner);
  if (!day && c.finished) { calendarAppend(inner, ...calendarNextSeason(c)); return box; }
  if (!day) return box;
  const preview = !day.done && !day.current;
  if (day.kind === 'todo') {
    const t = day.todo, seen = CAL_TODO_SEEN[calendarBase(t.code)] || null, said = calendarTodoLine(c.season, t.code), share = day.done ? 1 : t.target && t.count ? Math.min(1, t.count / t.target) : 0;
    calendarAppend(inner, seen ? calendarImg('emblem-' + calendarBase(t.code), 'cal-emblem' + (preview && seen.colour ? ' preview' : '')) : calendarImg('day-todo', 'cal-emblem-none'),
      el('div', { class: 'cal-todo-name' }, t.name),
      day.done ? el('div', { class: 'cal-todo-task' }, t.task + ' · done') : calendarTaskLine(t, true, 'cal-todo-task'),
      el('div', { class: 'cal-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(share * 100)), 'aria-label': t.name + ': progress' }, el('i', { style: 'width:' + Math.round(share * 100) + '%' })),
      el('div', { class: 'cal-rule' }),
      said ? calendarPortrait(said.speaker, 'cal-speaker') : null, said ? el('div', { class: 'cal-bubble' }, said.line) : null);
  } else if (day.kind === 'prize') {
    calendarAppend(inner, calendarImg('banner-prize', 'cal-banner'),
      el('div', { class: 'cal-mark', style: 'top:196px' }, day.done ? 'Claimed!' : 'Mark the date!'),
      el('div', { class: 'cal-copy', style: 'top:226px' }, day.done ? 'One of these fabulous prizes was yours to pick.' : 'One of these fabulous prizes will soon be available to a lucky winner. Which would you choose?'),
      el('div', { class: 'cal-prizes' }, ...day.prizes.map(calendarPrizeTile)));
  } else if (day.kind === 'override') {
    calendarAppend(inner, el('div', { class: 'cal-divider right', style: 'top:8px' }, calendarImg('divider-override')),
      el('div', { class: 'cal-copy', style: 'top:40px' }, day.done ? 'You chose one of these Hex Overrides.' : day.current ? 'Choose a powerful new Hex Override in the game.' : 'Unlocking soon! Check back on or after this date to choose a powerful new Hex Override.'),
      el('div', { class: 'cal-ovs', style: 'top:190px' }, ...day.overrides.map(calendarOverrideCard)),
      el('div', { class: 'cal-divider left', style: 'top:640px' }, calendarImg('divider-override')));
  } else if (day.kind === 'birthday') {
    const who = day.birthday || 'A Hex member';
    calendarAppend(inner, el('div', { class: 'cal-divider right', style: 'top:8px' }, calendarImg('divider-birthday')),
      calendarImg('banner-birthday', 'cal-banner birthday', ''),
      who !== 'Aoi' && CAL_HEX.includes(who) ? calendarPortrait(who, 'cal-banner-portrait') : null,
      el('div', { class: 'cal-mark', style: 'top:190px' }, day.done ? 'Happy birthday!' : 'Upcoming birthday'),
      el('div', { class: 'cal-copy', style: 'top:222px' }, day.done ? who + '’s Birthday has passed.' : 'Get ready, ' + who + '’s Birthday is just around the corner.'),
      el('div', { class: 'cal-buttons', 'aria-hidden': 'true' }, calendarImg('button-chat'), calendarImg('button-skip')),
      el('div', { class: 'cal-divider left', style: 'top:640px' }, calendarImg('divider-birthday')));
  }
  return box;
}
function calendarOverrideCard(o) {
  return el('div', { class: 'pom-raised cal-ov' + (o.taken ? ' taken' : ''), 'aria-description': o.effect + (o.taken ? ' (taken this year)' : '') },
    calendarPortrait(o.member, 'cal-ov-pic pom-sunken-pic'), el('span', { class: 'cal-ov-bar' }),
    el('div', { class: 'cal-ov-text' }, el('b', {}, o.member || 'Hex'), el('span', { class: 'cal-ov-name' }, o.name, calendarImg('icon-override-card'))));
}
const CAL_HEAD = { todo: ['icon-todo', 'To Do'], prize: ['icon-prize', 'Big Prize!'], override: ['icon-override', 'Override'], birthday: ['icon-birthday', 'Birthday'] };

// (s57, the owner) The Pom-2's four backgrounds, as POM-2 Settings > Background Selection offers them (each captured
// on the game's desktop). The game keeps the player's choice where Pantheon cannot read it, so Pantheon has its own,
// kept in this browser: 1 is the grassy hill the game starts with.
const CAL_WALLPAPERS = ['wallpaper.jpg', 'wallpaper-2.jpg', 'wallpaper-3.jpg', 'wallpaper-4.jpg'];
const CAL_WALLPAPER_KEY = 'pantheon.pomWallpaper';
function calendarWallpaper() { let n = 1; try { n = Number(localStorage.getItem(CAL_WALLPAPER_KEY)) || 1; } catch (e) { n = 1; } return n >= 1 && n <= CAL_WALLPAPERS.length ? n : 1; }
// The POM-2 Settings window, over the Calendar as in the game (its title bar green, the Calendar's olive behind it).
// Only its Background Selection: its other three options are about the game's KIM chats, which Pantheon has not.
// (a11y pass) The Overrides and POM-2 Settings windows take the keyboard when they open (their close button), close on
// Escape, and give it back to the button that opened them: the page is drawn anew each time, which left focus on its
// start, and only a long Tab through the page reached them.
const CAL_SETTINGS_APP = '.cal-app[aria-label="POM-2 Settings"]';
function calendarFocus(sel) { const n = document.querySelector(sel); if (n) n.focus({ preventScroll: true }); }
function calendarWindowClose(which, redraw) {
  calendarState[which] = false; redraw();
  calendarFocus(which === 'overrides' ? '.cal-overrides' : CAL_SETTINGS_APP);
}
function calendarEscape(which, redraw) { return e => { if (e.key === 'Escape') { e.stopPropagation(); calendarWindowClose(which, redraw); } }; }
function calendarSettings(redraw) {
  const now = calendarWallpaper();
  const pick = n => { try { localStorage.setItem(CAL_WALLPAPER_KEY, String(n)); } catch (e) { /* this visit only */ } redraw(); };
  return el('div', { class: 'pom-settings', role: 'dialog', 'aria-label': 'POM-2 Settings', onkeydown: calendarEscape('settings', redraw) },
    el('div', { class: 'pom-settings-bar' }, calendarImg('icon-settings'), el('span', {}, 'POM-2 Settings'),
      el('button', { class: 'pom-close', type: 'button', 'aria-label': 'Close the settings', onclick: () => calendarWindowClose('settings', redraw) })),
    el('div', { class: 'pom-settings-body' },
      el('b', {}, 'Background Selection'), el('div', {}, 'Choose from a variety of exciting background images!'),
      el('div', { class: 'pom-thumbs', role: 'radiogroup', 'aria-label': 'Background' }, ...CAL_WALLPAPERS.map((file, i) => el('button', { class: 'pom-thumb', type: 'button', role: 'radio', 'aria-checked': String(now === i + 1), 'aria-label': 'Background ' + (i + 1), onclick: () => pick(i + 1) },
        el('span', { class: 'pom-thumb-pic', style: 'background-image:url(' + pictureStamp(CAL_IMG + file) + ')' }),
        now === i + 1 ? calendarImg('icon-tick', 'pom-tick') : el('span', { class: 'pom-box' }))))));
}

// Scales the 1440 px window to the space it has: its box (.pom-fit, never wider than the page) is watched, so the
// window fits when its tab is first shown (it is drawn while hidden, with no width yet) and whenever the page resizes.
// The width goes through PantheonStageFit (engine/stage-fit.js): a scrollbar that comes and goes can't make it flicker.
function calendarFit(box) {
  const room = !box ? 0 : typeof PantheonStageFit !== 'undefined' ? PantheonStageFit.room(box, box.clientWidth, null, () => { if (box.isConnected) calendarFit(box); }) : box.clientWidth;
  const stage = box ? box.querySelector('.pom-stage') : null;
  if (stage && room > 0) {
    // (2026-12-19, display audit) never smaller than the floor (PantheonStageFit.FLOOR): below it the box scrolls sideways
    const F = typeof PantheonStageFit !== 'undefined' && PantheonStageFit.zoom ? PantheonStageFit.zoom(room, 1440, PantheonStageFit.FLOOR.pom) : { zoom: Math.min(1, room / 1440), scroll: false };
    stage.style.setProperty('--pom-zoom', String(F.zoom));
    box.classList.toggle('stage-scroll', F.scroll);
    box.style.height = Math.round(1080 * F.zoom) + (F.scroll ? Math.max(0, box.offsetHeight - box.clientHeight) : 0) + 'px';
  }
}
// (bug hunt 4) A stage taken off the page is no longer watched (as ghFitWatch, app/js/game-helminth.js).
const calendarFitSeen = new WeakSet();
const calendarFitWatch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(entries => {
  for (const e of entries) { const box = e.target; if (box.isConnected) { calendarFitSeen.add(box); calendarFit(box); } else if (calendarFitSeen.has(box)) calendarFitWatch.unobserve(box); }
}) : null;

// The calendar window, or null when there is no season in the live game info.
function calendarWindow(world, now) {
  calendarLoadNames();
  if (!world || !world.calendar || !Array.isArray(world.calendar.list) || !world.calendar.list.length || typeof PantheonCalendar === 'undefined') return null;
  const facts = typeof account !== 'undefined' && account && account.kairos ? account.kairos.calendar : null;
  let wanted = null;
  try { wanted = new Set((typeof kairosWanted === 'function' ? kairosWanted() : []).map(w => PantheonWatch.plainId(w.id))); } catch (e) { wanted = null; }
  const c = PantheonCalendar.build(world.calendar, facts, calendarState.names || {}, now,
    { itemName: id => kairosItemName(PantheonWatch.plainId(id)), isWanted: id => !!(wanted && wanted.has(PantheonWatch.plainId(id))) });
  if (!c) return null;
  if (calendarState.selected === undefined) calendarState.selected = c.current ? c.current.index : null;
  const month = c.months.find(m => m.month === calendarState.month) || c.months.find(m => m.hasToday) || c.months[0];
  const redraw = () => { if (typeof kairosRedraw === 'function') kairosRedraw(); };

  const head = el('div', { class: 'pom-sunken cal-head' }, calendarYear(),
    el('span', { class: 'cal-season cal-season-' + c.season.toLowerCase() }, c.season.toUpperCase()),
    el('div', { class: 'cal-deco cal-deco-' + c.season.toLowerCase(), 'aria-hidden': 'true' }),
    el('div', { class: 'cal-months', role: 'tablist', 'aria-label': 'Months' }, el('span', { class: 'cal-month-name' }, month.name),
      ...c.months.map(m => [el('span', { class: 'cal-dash', 'aria-hidden': 'true' }),
        el('button', { class: 'cal-tab', type: 'button', role: 'tab', 'aria-selected': String(m === month), 'aria-label': m.name,
          onclick: () => { calendarState.month = m.month; calendarState.selected = null; redraw(); } }, calendarImg(c.finished ? 'tab-done' : m === month ? 'tab-on' : 'tab-off'))]).flat()),
    el('div', { class: 'cal-next' }, 'Next Season: ', calendarImg('icon-clock'), c.left ? PantheonKairos.span(c.left).replace(/(\d)[\s\u00a0]+([dhm])/g, '$1$2') : '—'   /* the game writes "1d 20h" */));

  const grid = el('div', { class: 'cal-grid cal-grid-' + c.season.toLowerCase(), role: 'grid', 'aria-label': month.name + ' 1999' });   // (s58) each season colours its days
  const cells = [].concat(...month.weeks);
  while (cells.length < 42) cells.push(null);   // the game always draws six weeks
  for (const cell of cells) {
    if (!cell) { grid.append(el('div', { class: 'cal-cell cal-blank', 'aria-hidden': 'true' })); continue; }
    const ev = cell.event != null ? c.days[cell.event] : null;
    const sel = ev && !c.finished && calendarState.selected === ev.index;
    const label = cell.date + ' ' + month.name + (ev ? ': ' + ({ todo: 'To Do', prize: 'Prize', override: 'Hex Override', birthday: 'Birthday' }[ev.kind] || 'event') + (ev.done ? ', done' : ev.current ? ', today' : '') : '');
    // As in the game a done day is grey with a grey picture and no mark; once the season is finished a day picks nothing.
    grid.append(el('button', { class: 'cal-cell cal-' + cell.state + (sel ? ' selected' : '') + (ev && ev.done ? ' done' : ''), type: 'button', role: 'gridcell', 'aria-label': label, 'aria-pressed': ev && !c.finished ? String(!!sel) : null,
      onclick: () => { if (c.finished) return; calendarState.selected = ev ? ev.index : null; redraw(); } },
      el('span', { class: 'cal-date' }, String(cell.date)), ev && ev.kind !== 'other' ? calendarImg('day-' + ev.kind, 'cal-day-pic') : null));
  }
  const gridbox = el('div', { class: 'pom-sunken cal-gridbox' },
    el('div', { class: 'cal-dows', 'aria-hidden': 'true' }, ...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => el('div', { class: 'pom-raised cal-dow' }, d))), grid);

  const day = calendarState.selected != null && !c.finished ? c.days[calendarState.selected] : null;
  const headOf = day && CAL_HEAD[day.kind];
  const title = headOf ? [headOf[0], headOf[1] + (!day.done && !day.current ? ' (Preview)' : '')] : null;
  const showMembers = day && day.kind === 'override';
  const right = [
    el('button', { class: 'pom-raised cal-overrides', type: 'button', disabled: c.overridesTaken.length ? null : '', 'aria-description': c.overridesTaken.length ? 'The Hex Overrides you have taken this year' : 'No Hex Override taken yet this year',
      onclick: () => { calendarState.overrides = true; redraw(); calendarFocus('.ovw .pom-close'); } }, calendarImg('icon-overrides-button'), 'OVERRIDES'),
    showMembers ? el('div', { class: 'cal-members' }, ...CAL_HEX.map(m => el('span', { title: m }, calendarPortrait(m), String(c.perMember[m] || 0)))) : null,
    title ? el('div', { class: 'cal-panel-head' }, calendarImg(title[0]), el('span', {}, title[1].toUpperCase())) : null,
    calendarPanel(c, day)];

  const next = c.nextTodo;
  // (the owner) The Calendar is a window on the Pom-2's desktop: its × closes it and shows the desktop; the calendar in
  // the taskbar opens it again where it was; the tools open the POM-2 Settings window over it (its background). The other
  // apps in the taskbar are the game's and open nothing here.
  const toggle = closed => { calendarState.closed = closed; redraw(); };
  const app = (name, x, label, open) => open ? el('button', { class: 'cal-app', type: 'button', style: 'left:' + x + 'px', 'aria-label': label, onclick: open }, calendarImg('app-' + name))
    : el('span', { class: 'cal-app', style: 'left:' + x + 'px', 'aria-hidden': 'true' }, calendarImg('app-' + name));
  const stage = el('div', { class: 'pom-stage no-names' },   // the game's own words: Pantheon's name links stay out
    el('div', { class: 'pom-desktop', 'aria-hidden': 'true', style: 'background-image:url(' + pictureStamp(CAL_IMG + CAL_WALLPAPERS[calendarWallpaper() - 1]) + ')' }),
    calendarState.closed ? null : el('div', { class: 'pom-titlebar' }, calendarImg('icon-window'), el('span', {}, 'Calendar'),
      el('button', { class: 'pom-close', type: 'button', 'aria-label': 'Close the calendar', onclick: () => toggle(true) })),
    calendarState.closed ? null : el('div', { class: 'pom-body' }, head, gridbox, ...right),
    calendarState.overrides && !calendarState.closed ? calendarOverridesWindow(c, redraw) : null,
    calendarState.settings ? calendarSettings(redraw) : null,
    el('div', { class: 'pom-wall' }, c.finished ? null : el('b', { class: 'cal-wall-todo' }, 'TO DO:'), el('b', { class: 'cal-wall-date' }, c.todayLabel), calendarImg('icon-date', 'cal-date-pic')),
    el('div', { class: 'pom-taskbar' }, c.finished ? null : calendarImg('task-todo', 'cal-task-pic'),
      app('map', 589), app('calendar', 675, calendarState.closed ? 'Open the calendar' : 'Calendar', () => toggle(false)), app('chat', 757),
      app('book', 1173), app('tools', 1255, 'POM-2 Settings', () => { calendarState.settings = !calendarState.settings; redraw(); calendarFocus(calendarState.settings ? '.pom-settings .pom-close' : CAL_SETTINGS_APP); }), app('power', 1335),
      // a finished season's taskbar holds only the apps (seen in the game)
      c.finished ? null : next ? el('div', { class: 'cal-task-name' }, next.todo.name) : el('div', { class: 'cal-task-name' }, 'All done'),
      c.finished ? null : next ? calendarTaskLine(next.todo, next.current, 'cal-task-line') : el('div', { class: 'cal-task-line' }, 'Every To Do this season is done.')));
  const fit = el('div', { class: 'pom-fit' }, stage);
  if (calendarFitWatch) calendarFitWatch.observe(fit); else requestAnimationFrame(() => calendarFit(fit));
  const known = c.known ? '' : ' (your progress shows once Pantheon has read your account for this season)';
  return el('section', { class: 'section' }, el('h2', {}, '1999 calendar'),
    el('p', { class: 'dim' }, c.done + ' of ' + c.total + ' days done · ' + c.todosDone + ' of ' + c.todos + ' To Do tasks' + known + '.'),
    fit);
}
