// Janus's "Year in review" tab (plan 53), laid out after Steam's yearly replay. Asked: "Look at Steam's
// year-in-review profile layout", "Yes, plan for this", "I want hours in Warframe, hours in mission, and missions",
// "Year in review", then "Build it". The numbers come from app/js/engine/year-review.js over Janus's sources
// (janusSources); the pictures are drawn here, on a canvas, and saved with the share window's save path (friends.js).
'use strict';

const yearView = { offset: 0, view: 'timeline', name: null, friends: null, friendsBusy: false };

const yearPct = v => (v == null ? '-' : v > 0 && v < 0.005 ? '<1%' : Math.round(v * 100) + '%');
const yearNum = v => (v == null ? '-' : Number(v) >= 10 ? Math.round(v).toLocaleString(PantheonFormat.locale()) : (Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale()));
const yearDate = ms => new Date(ms).toLocaleDateString(PantheonFormat.locale(), { weekday: 'short', day: 'numeric', month: 'long' });

function yearReviewFor(offset) {
  const now = Date.now();
  return PantheonYear.yearReview(janusSources(), new Date(now).getFullYear() - (offset || 0), now);
}
function yearItem(id) { return ((account && account.arsenal) || []).find(x => x.id === id) || null; }
function yearPic(id, size, label) { const a = yearItem(id); return a && typeof itemPicture === 'function' ? itemPicture(a.picture || a.type, size, label || a.name) : null; }
function yearPicUrl(id) { const a = yearItem(id); return a && typeof PantheonPictures !== 'undefined' ? PantheonPictures.pictureUrl(a.picture || a.type) : null; }
function yearShareBtn(part) { return el('button', { class: 'btn btn-quiet btn-small yr-share', type: 'button', onclick: () => openYearShare(part) }, 'Share this'); }

// The in-game name (from DE's profile, as the share window does), read once.
function yearLoadName() {
  if (yearView.name !== null || typeof shareDefaultName !== 'function') return;
  yearView.name = '';
  shareDefaultName().then(n => { yearView.name = n || ''; if (current === 'janus') show('janus'); }).catch(() => { });
}
// Friends' reviews of the same year, from their Pantheon files (each file read once, only the review kept).
async function yearLoadFriends() {
  if (yearView.friends !== null || yearView.friendsBusy) return;
  yearView.friendsBusy = true;
  const out = [];
  try {
    const list = ((await api('/api/friends')).friends || []).slice(0, 12);
    for (const f of list) {
      try {
        const text = await (await fetch('/api/friends/file?id=' + encodeURIComponent(f.id), { headers: { 'X-Pantheon-Token': TOKEN } })).text();
        const back = PantheonAccountShare.readAccountFile(text);
        const rv = back.ok && back.file.stats && back.file.stats.review;
        if (rv) out.push({ name: back.file.name || f.name || 'A friend', review: rv });
      } catch (e) { }
    }
  } catch (e) { }
  yearView.friends = out; yearView.friendsBusy = false;
  if (current === 'janus') show('janus');
}

// A radar of the mission families (share of mission time), as SVG.
function yearRadar(families, size) {
  const ns = 'http://www.w3.org/2000/svg', n = families.length, S = size || 260, cx = S / 2, cy = S / 2, R = S / 2 - 50;
  const top = Math.max(0.05, ...families.map(f => f.share));
  const svg = document.createElementNS(ns, 'svg'), add = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
  svg.setAttribute('viewBox', '0 0 ' + S + ' ' + S); svg.setAttribute('width', String(S)); svg.setAttribute('height', String(S)); svg.setAttribute('class', 'yr-radar');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'What you played: ' + families.map(f => f.label + ' ' + yearPct(f.share)).join(', '));
  const at = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  for (const k of [0.33, 0.66, 1]) add('polygon', { points: families.map((_, i) => at(i, R * k).join(',')).join(' '), class: 'yr-radar-ring' });
  families.forEach((f, i) => { const [x, y] = at(i, R); add('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'yr-radar-ring' }); const [lx, ly] = at(i, R + 22); add('text', { x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'middle', class: 'yr-radar-label' }, f.label); });
  add('polygon', { points: families.map((f, i) => at(i, R * f.share / top).join(',')).join(' '), class: 'yr-radar-shape' });
  return svg;
}

// Month columns (vertical), stacked by part: rows [{ label, parts: [{ value, colour }], note }]. unit: ' h'.
function yearColumns(rows, opts) {
  const o = opts || {}, top = Math.max(0.0001, ...rows.map(r => r.parts.reduce((a, p) => a + p.value, 0)));
  return el('div', { class: 'yr-cols', role: 'img', 'aria-label': (o.label || 'By month') + ': ' + rows.map(r => r.label + ' ' + yearNum(r.parts.reduce((a, p) => a + p.value, 0)) + (o.unit || '')).join(', ') },
    ...rows.map(r => {
      const sum = r.parts.reduce((a, p) => a + p.value, 0);
      return el('div', { class: 'yr-col' + (r.note ? ' yr-col-none' : ''), title: r.label + ': ' + (r.note || yearNum(sum) + (o.unit || '')) },
        el('div', { class: 'yr-col-bar' }, ...r.parts.filter(p => p.value > 0).map(p => el('span', { style: 'height:' + (100 * p.value / top).toFixed(2) + '%;background:' + p.colour }))),
        el('div', { class: 'yr-col-label' }, r.label));
    }));
}

// The page. A year with too few records still shows what there is, under a note saying so.
function renderYearReview() {
  const off = yearView.offset, r = yearReviewFor(off), h = r.headline, out = [];
  yearLoadName();
  const step = d => { yearView.offset = Math.max(0, yearView.offset + d); show('janus'); };
  out.push(el('div', { class: 'row-actions janus-picker' },
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => step(1), 'aria-label': 'The year before' }, '\u2039 Earlier'),
    el('h2', { class: 'janus-label' }, String(r.year)),
    el('button', Object.assign({ class: 'btn btn-secondary btn-small', type: 'button', onclick: () => step(-1), 'aria-label': 'The year after' }, off === 0 ? { disabled: '' } : {}), 'Later \u203A'),
    el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => openYearShare('summary') }, 'Share as a picture')));
  if (!r.enough) {
    const from = [r.recordsFrom.missions ? 'missions recorded from ' + janusDate(r.recordsFrom.missions) : 'no missions recorded (mission tracking is off)', r.recordsFrom.profile ? 'DE\'s numbers kept daily from ' + janusDate(r.recordsFrom.profile) : 'no daily copies of DE\'s numbers yet'];
    out.push(el('p', { class: 'dim yr-thin' }, 'Not much of ' + r.year + ' is on record yet (' + from.join('; ') + '). A full review needs missions on 30 days, or 60 days of DE\'s numbers: this year has ' + r.missionDays + ' and ' + r.copiesIn + '. Here is what there is.'));
  }
  // 1. The title band.
  const who = yearView.name ? yearView.name + '\'s' : 'Your';
  out.push(el('section', { class: 'yr-title no-names' }, el('div', { class: 'yr-who' }, who), el('div', { class: 'yr-big' }, 'Year in Warframe ' + r.year + (r.soFar ? ', so far' : '')), el('p', { class: 'yr-sentence' }, r.sentence)));
  // 2. The three headline numbers, then the tiles.
  const ly = r.lastYear, more = (k, v) => { if (!ly || ly[k] == null || v == null) return null; const d = v - ly[k]; return d === 0 ? 'the same as last year' : yearNum(Math.abs(d)) + (d > 0 ? ' more' : ' fewer') + ' than last year'; };
  const big = (label, v, notes) => el('div', { class: 'yr-head-tile' }, el('div', { class: 'yr-head-value' }, v == null ? '-' : yearNum(v)), el('div', { class: 'yr-head-label' }, label), ...notes.filter(Boolean).map(t => el('div', { class: 'yr-note' }, t)));
  out.push(el('div', { class: 'yr-headline' },
    big('Hours in Warframe', h.hoursGame, [h.hoursGame == null ? 'needs DE\'s daily numbers' : h.hoursGamePartial ? 'counted from ' + (h.hoursGameSince ? janusDate(h.hoursGameSince) : 'the first daily copy') : null, more('hoursGame', h.hoursGame)]),
    big('Hours in missions', h.hoursMissions, [h.hoursMissions == null ? 'needs mission tracking' : h.missionsRecordedFrom ? 'recorded from ' + janusDate(h.missionsRecordedFrom) : null, more('hoursMissions', h.hoursMissions)]),
    big('Missions', h.missions, [h.missionsFrom === 'ledger' ? 'recorded by Pantheon' : null, more('missions', h.missions)])));
  const tile = (label, v, k, since) => (v == null ? null : el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, label), el('div', { class: 'figure-value' }, (k === 'mrGain' && v > 0 ? '+' : '') + yearNum(v)), more(k, v) ? el('div', { class: 'figure-note' }, more(k, v)) : null, since ? el('div', { class: 'figure-note' }, 'counted from ' + janusDate(since)) : null));
  out.push(el('div', { class: 'figures section' }, tile('Mastery Ranks gained', h.mrGain, 'mrGain'), tile('Items mastered', h.maxed, 'maxed'), tile('New items', h.newItems, 'newItems'), tile('Steel Path missions', h.steelPath, 'steelPath'), tile('Kills', h.kills, 'kills', h.killsSince)));
  // 3. The top three Warframes, and the top five weapons.
  if (r.top.length) {
    out.push(el('section', { class: 'section' }, el('div', { class: 'yr-sec-head' }, el('h2', {}, 'Most played Warframes'), yearShareBtn('top')),
      el('p', { class: 'dim' }, 'By share of your mission time.'),
      el('div', { class: 'yr-top no-names' }, ...r.top.map(f => el('div', { class: 'yr-top-card' }, el('div', { class: 'yr-top-pic' }, yearPic(f.itemId, 'xl', f.name)), el('div', { class: 'yr-top-name' }, f.name),
        el('div', { class: 'yr-top-nums' }, el('span', {}, el('b', {}, yearPct(f.share)), ' of mission time'), el('span', {}, el('b', {}, f.missions.toLocaleString(PantheonFormat.locale())), PantheonFormat.word(f.missions, ' mission')))))),
      r.weapons.length ? el('div', { class: 'yr-weapons no-names' }, ...r.weapons.slice(0, 5).map(w => el('div', { class: 'yr-weapon' }, yearPic(w.itemId, 'l', w.name), el('span', { class: 'yr-tag' }, yearPct(w.share)), el('span', { class: 'yr-weapon-name' }, w.name)))) : null));
  }
  // 4. Against last year and your friends.
  yearLoadFriends();
  const friends = (yearView.friends || []).filter(f => f.review.year === r.year);
  const rows = [
    { label: 'Missions', you: h.missions, last: ly && ly.missions, key: 'missions' },
    { label: 'Hours in Warframe', you: h.hoursGame, last: ly && ly.hoursGame, key: 'hoursGame' },
    { label: 'Hours in missions', you: h.hoursMissions, last: ly && ly.hoursMissions, key: 'hoursMissions' },
    { label: 'Longest streak (days)', you: r.streak ? r.streak.days : null, last: null, key: 'streak' }].filter(x => x.you != null);
  if (rows.length && (ly || friends.length)) {
    out.push(el('section', { class: 'section' }, el('h2', {}, 'How your year compares'), el('p', { class: 'dim' }, 'Against your own last year' + (friends.length ? ' and the friends who shared their ' + r.year + ' review with you.' : '. Friends who share their year in review with you show here too.')),
      ...rows.map(x => {
        const marks = [{ who: 'You', v: x.you, me: true }].concat(x.last != null ? [{ who: 'You, ' + (r.year - 1), v: x.last }] : []).concat(friends.map(f => ({ who: f.name, v: f.review[x.key] }))).filter(m => m.v != null);
        const top = Math.max(0.0001, ...marks.map(m => m.v));
        return el('div', { class: 'yr-compare' }, el('h3', {}, x.label), ...marks.map(m => el('div', { class: 'yr-compare-row' + (m.me ? ' yr-me' : '') }, el('span', { class: 'yr-compare-who' }, m.who),
          el('span', { class: 'yr-compare-track' }, el('span', { style: 'width:' + (100 * m.v / top).toFixed(1) + '%' })), el('b', {}, yearNum(m.v)))));
      })));
  }
  // 5 and 6. What you played, and how.
  if (r.splits) {
    const ring = (share, label) => (typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(Math.round((share || 0) * 100), 100, { size: 96, text: yearPct(share), label }) : el('p', {}, label + ': ' + yearPct(share)));
    out.push(el('section', { class: 'section' }, el('h2', {}, 'What you played, and how'), el('div', { class: 'yr-play' },
      el('div', {}, yearRadar(r.families, 280), r.otherShare > 0.02 ? el('p', { class: 'dim' }, 'Other kinds of mission: ' + yearPct(r.otherShare) + '.') : null),
      el('div', { class: 'yr-rings' }, ring(r.splits.squad.time != null ? r.splits.squad.time : r.splits.squad.missions, 'In a squad'), ring(1 - (r.splits.squad.time != null ? r.splits.squad.time : r.splits.squad.missions), 'Solo'),
        ring(r.splits.steelPath.time != null ? r.splits.steelPath.time : r.splits.steelPath.missions, 'On the Steel Path'), ring(1 - (r.splits.steelPath.time != null ? r.splits.steelPath.time : r.splits.steelPath.missions), 'Normal')),
      el('p', { class: 'dim' }, 'Shares of your mission time' + (r.splits.squad.time == null ? ' (of missions: no times were recorded)' : '') + '.'))));
  }
  // 7. By the numbers.
  if (r.numbers.length || r.gained.length) {
    const resName = t => (typeof itemTypeName === 'function' ? itemTypeName(t) : t);
    out.push(el('section', { class: 'section' }, el('h2', {}, 'By the numbers'), el('ul', { class: 'yr-leaders no-names' },
      ...r.numbers.map(n => el('li', {}, el('span', {}, n.label), el('span', { class: 'yr-dots' }), el('b', {}, (n.value > 0 && /Credits|Platinum|Endo/.test(n.label) ? '+' : '') + Math.round(n.value).toLocaleString(PantheonFormat.locale())))),
      ...r.gained.slice(0, 3).map(g => el('li', {}, el('span', {}, resName(g.type) + ' gained'), el('span', { class: 'yr-dots' }), el('b', {}, g.n.toLocaleString(PantheonFormat.locale())))))));
  }
  // 8. Hours by month, stacked by the top three Warframes.
  if (r.months.some(m => m.missionHours > 0 || m.gameHours)) {
    const colours = ['var(--ch-1)', 'var(--ch-2)', 'var(--ch-3)'], useMissions = r.months.some(m => m.missionHours > 0);
    const rows = r.months.map(m => ({ label: m.label, note: m.future ? 'still to come' : m.noRecords ? 'no records' : null,
      parts: useMissions ? m.parts.map((p, i) => ({ value: p.hours, colour: colours[i] })).concat([{ value: m.otherHours, colour: 'var(--ch-other)' }]) : [{ value: m.gameHours || 0, colour: 'var(--ch-1)' }] }));
    out.push(el('section', { class: 'section' }, el('div', { class: 'yr-sec-head' }, el('h2', {}, useMissions ? 'Hours in missions, by month' : 'Hours in Warframe, by month'), yearShareBtn('months')),
      yearColumns(rows, { unit: ' h', label: 'Hours by month' }),
      useMissions && r.top.length ? el('div', { class: 'ch-legend no-names' }, ...r.top.map((f, i) => el('span', { class: 'ch-key' }, el('span', { class: 'yr-swatch', style: 'background:' + colours[i] }), f.name)), el('span', { class: 'ch-key' }, el('span', { class: 'yr-swatch', style: 'background:var(--ch-other)' }), 'Other')) : null,
      r.months.some(m => m.noRecords) ? el('p', { class: 'dim' }, 'A month with no records is one Pantheon has no missions or daily numbers for.') : null));
  }
  // 9. Finished this year.
  if (r.finished.length) {
    out.push(el('section', { class: 'section' }, el('h2', {}, 'Finished this year'), el('ul', { class: 'yr-finished no-names' }, ...r.finished.slice(0, 40).map(f => el('li', {}, f.itemId ? yearPic(f.itemId, 's', f.label) : el('span', { class: 'yr-rank-badge' }, 'MR'),
      el('span', {}, el('b', {}, f.kind === 'maxed' ? f.label + ' mastered' : f.label), el('span', { class: 'dim' }, ' ' + yearDate(f.at)))))),
      r.finished.length > 40 ? el('p', { class: 'dim' }, (r.finished.length - 40) + ' more.') : null, el('p', { class: 'dim' }, 'The date is when Pantheon first saw it.')));
  }
  // 10. The longest streak.
  if (r.streak) {
    const ticks = Math.min(r.streak.days, 120);
    out.push(el('section', { class: 'section yr-streak' }, el('div', { class: 'yr-sec-head' }, el('h2', {}, 'Longest daily streak: ' + r.streak.days + PantheonFormat.word(r.streak.days, ' day', ' days')), yearShareBtn('streak')),
      el('div', { class: 'yr-ticks', 'aria-hidden': 'true' }, ...Array.from({ length: ticks }, () => el('span'))),
      el('div', { class: 'yr-tick-ends' }, el('span', {}, yearDate(r.streak.from)), el('span', {}, yearDate(r.streak.to))),
      el('p', {}, r.streak.frames ? 'In that time you played ' + r.streak.frames + PantheonFormat.word(r.streak.frames, ' Warframe.', ' different Warframes.') : ''),
      el('p', { class: 'dim' }, r.streak.source === 'de' ? 'From DE\'s daily numbers: a day counts when your missions completed went up since the day before.' : r.streak.source === 'both' ? 'From your mission records and DE\'s daily numbers.' : 'From your mission records.')));
  }
  // 11. Each top Warframe.
  r.top.forEach((f, i) => {
    const colour = ['var(--ch-1)', 'var(--ch-2)', 'var(--ch-3)'][i];
    out.push(el('section', { class: 'section yr-frame no-names' },
      el('div', { class: 'yr-frame-banner' }, yearPic(f.itemId, 'xl', f.name), el('div', {}, el('div', { class: 'yr-sec-head' }, el('h2', {}, f.name), yearShareBtn('frame:' + f.itemId)),
        el('div', { class: 'yr-frame-nums' }, el('span', {}, el('b', {}, yearPct(f.share)), ' of mission time'), el('span', {}, el('b', {}, f.missions.toLocaleString(PantheonFormat.locale())), ' missions'), el('span', {}, el('b', {}, String(f.streak ? f.streak.days : 0)), ' day streak')),
        f.backUp >= 0 ? el('p', { class: 'dim' }, 'Picked back up in ' + PantheonYear.MONTHS[f.backUp] + '.') : null,
        f.maxed ? el('p', {}, 'Mastered this year.') : f.rankFrom != null && f.rankTo > f.rankFrom ? el('p', {}, 'Ranked from ' + f.rankFrom + ' to ' + f.rankTo + '.') : null)),
      yearColumns(f.months.map((ms, mi) => ({ label: PantheonYear.MONTHS[mi].slice(0, 3), parts: [{ value: ms / 3600000, colour }] })), { unit: ' h', label: f.name + ', hours by month' })));
  });
  // 12. Every Warframe and weapon used.
  if (r.gear.length) {
    const tabs = el('div', { class: 'row-actions' }, ...[['timeline', 'Timeline'], ['grid', 'Grid']].map(([v, t]) => el('button', { class: 'btn btn-small ' + (yearView.view === v ? 'btn-main' : 'btn-secondary'), type: 'button', 'aria-pressed': String(yearView.view === v), onclick: () => { yearView.view = v; show('janus'); } }, t)));
    let body;
    if (yearView.view === 'grid') {
      const top = Math.max(1, ...r.gear.map(g => g.timeMs || g.missions));
      body = el('div', { class: 'yr-grid no-names' }, ...r.gear.map(g => { const w = (g.timeMs || g.missions) / top; return el('div', { class: 'yr-grid-item', title: g.name + ': ' + yearPct(g.share) + ', ' + g.missions + ' missions' }, yearPic(g.itemId, w > 0.4 ? 'l' : w > 0.1 ? 'm' : 's', g.name), el('span', { class: 'yr-tag' }, yearPct(g.share)), g.isNew ? el('span', { class: 'yr-new' }, 'new') : null); }));
    } else {
      body = el('div', { class: 'yr-timeline no-names' }, ...r.timeline.map(m => el('div', { class: 'yr-month' }, el('h3', {}, m.label),
        el('div', { class: 'yr-month-row' }, ...m.frames.slice(0, 8).map(f => el('div', { class: 'yr-month-item' }, yearPic(f.itemId, 'm', f.name), el('span', { class: 'yr-tag' }, yearPct(f.share)), f.isNew ? el('span', { class: 'yr-new' }, 'new this year') : null))))));
    }
    out.push(el('section', { class: 'section' }, el('h2', {}, 'Everything you played with'), el('p', { class: 'dim' }, yearView.view === 'grid' ? 'Every Warframe and weapon used, larger the more you used it.' : 'Each month\'s Warframes, with their share of that month\'s mission time.'), tabs, body));
  }
  out.push(el('p', { class: 'dim' }, 'Hours in Warframe and missions come from DE\'s public profile, of which Pantheon keeps one copy a day; hours in missions, the Warframes and weapons, mission kinds and squads from the missions Pantheon recorded; ranks and items from your inventory reads. Nothing is sent anywhere unless you save a picture or a file and send it yourself.'));
  return out;
}

// ---------- The pictures ----------
const YEAR_SIZES = { square: [1080, 1080, 'Square (1080 x 1080)'], wide: [1200, 675, 'Wide (1200 x 675)'], tall: [1080, 1920, 'Tall (1080 x 1920)'] };
const yearShare = { size: 'square' };

function yearLoadImage(url) {
  return new Promise(res => { if (!url) { res(null); return; } const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); img.src = url; });
}

// Draws one picture of the review: part is summary, top, months, streak or frame:<id>.
async function drawYearCard(canvas, r, sizeKey, part, name) {
  const [W, H] = YEAR_SIZES[sizeKey] || YEAR_SIZES.square, c = friendsThemeColours(), x = canvas.getContext('2d'), k = Math.min(W, H) / 1080;
  const cs = getComputedStyle(document.documentElement), series = [1, 2, 3].map(i => (cs.getPropertyValue('--ch-' + i) || '').trim() || '#c98500');
  canvas.width = W; canvas.height = H;
  const font = (px, weight) => (weight || '') + ' ' + Math.round(px * k) + 'px ' + c.font;
  const fit = (text, max) => { let t = String(text); if (x.measureText(t).width <= max) return t; while (t && x.measureText(t + '\u2026').width > max) t = t.slice(0, -1); return t + '\u2026'; };
  // The background: a dimmed, tilted mosaic of the year's gear, in the theme's colours.
  const urls = r.gear.slice(0, 30).map(g => yearPicUrl(g.itemId)).filter(Boolean), imgs = (await Promise.all(urls.map(yearLoadImage))).filter(Boolean);
  x.fillStyle = c.bg; x.fillRect(0, 0, W, H);
  if (imgs.length) {
    x.save(); x.translate(W / 2, H / 2); x.rotate(-0.18); x.globalAlpha = 0.35;
    const t = 190 * k, cols = Math.ceil(W * 1.6 / t), rowsN = Math.ceil(H * 1.6 / t);
    for (let i = 0; i < cols * rowsN; i++) { const img = imgs[i % imgs.length], cx = (i % cols) * t - W * 0.8, cy = Math.floor(i / cols) * t - H * 0.8; x.drawImage(img, cx, cy, t - 8 * k, t - 8 * k); }
    x.restore();
    x.fillStyle = c.bg; x.globalAlpha = 0.78; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
  }
  x.fillStyle = c.accent; x.fillRect(0, 0, W, 8 * k);
  const pad = 60 * k;
  // The head.
  x.textBaseline = 'alphabetic'; x.fillStyle = c.accent; x.font = font(40, '700');
  x.fillText(fit((PantheonAccountShare.cleanName(name) || 'My') + (name ? '\'s' : ''), W * 0.6), pad, pad + 40 * k);
  x.fillStyle = c.text; x.font = font(58, '800');
  x.fillText(fit('YEAR IN WARFRAME ' + r.year, W - 2 * pad), pad, pad + 108 * k);
  if (r.soFar) { x.fillStyle = c.dim; x.font = font(24); x.fillText('so far', pad, pad + 146 * k); }
  let y = pad + 190 * k;
  const h = r.headline;
  const tiles = (list, ty, th) => {
    const n = list.length, gap = 24 * k, tw = (W - 2 * pad - (n - 1) * gap) / n;
    list.forEach((t, i) => {
      const tx = pad + i * (tw + gap);
      x.fillStyle = 'rgba(255,255,255,0.08)'; x.fillRect(tx, ty, tw, th);
      x.textAlign = 'center'; x.fillStyle = c.text; x.font = font(th > 200 * k ? 96 : 64, '800'); x.fillText(fit(t.v, tw - 20 * k), tx + tw / 2, ty + th * 0.58);
      x.fillStyle = c.text; x.font = font(26, '600'); x.fillText(fit(t.label, tw - 20 * k), tx + tw / 2, ty + th * 0.82); x.textAlign = 'left';
    });
  };
  const covers = (list, ty, ch, label) => {
    x.textAlign = 'center'; x.fillStyle = c.text; x.font = font(30, '700'); x.fillText(label, W / 2, ty); x.textAlign = 'left';
    const n = list.length, gap = 20 * k, cw = Math.min((W - 2 * pad - (n - 1) * gap) / Math.max(1, n), ch * 0.75), total = n * cw + (n - 1) * gap, sx = (W - total) / 2;
    return Promise.all(list.map(g => yearLoadImage(yearPicUrl(g.itemId)))).then(pics => {
      list.forEach((g, i) => {
        const cx = sx + i * (cw + gap), cy = ty + 24 * k;
        x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(cx, cy, cw, ch);
        if (pics[i]) { const s = Math.min(cw, ch * 0.8); x.drawImage(pics[i], cx + (cw - s) / 2, cy + (ch * 0.85 - s) / 2, s, s); }
        x.fillStyle = c.text; x.font = font(20, '600'); x.textAlign = 'center'; x.fillText(fit(g.name, cw - 10 * k), cx + cw / 2, cy + ch - 12 * k);
        const tag = yearPct(g.share), tw = Math.max(80 * k, x.measureText(tag).width + 30 * k);
        x.fillStyle = '#f2f2f2'; x.fillRect(cx + cw / 2 - tw / 2, cy + ch + 12 * k, tw, 40 * k);
        x.fillStyle = '#16181d'; x.font = font(24, '600'); x.fillText(tag, cx + cw / 2, cy + ch + 41 * k); x.textAlign = 'left';
      });
    });
  };
  const bars = (vals, ty, bh, colour) => {
    const n = vals.length, gap = 10 * k, bw = (W - 2 * pad - (n - 1) * gap) / n, top = Math.max(0.0001, ...vals.map(v => v.value));
    vals.forEach((v, i) => {
      const bx = pad + i * (bw + gap), hh = bh * v.value / top;
      x.fillStyle = colour; x.fillRect(bx, ty + bh - hh, bw, hh);
      x.fillStyle = c.dim; x.font = font(20); x.textAlign = 'center'; x.fillText(v.label, bx + bw / 2, ty + bh + 28 * k); x.textAlign = 'left';
    });
  };
  if (part === 'summary') {
    tiles([{ v: h.hoursGame == null ? '-' : yearNum(h.hoursGame), label: 'Hours in Warframe' }, { v: h.hoursMissions == null ? '-' : yearNum(h.hoursMissions), label: 'Hours in missions' }, { v: h.missions == null ? '-' : yearNum(h.missions), label: 'Missions' }], y, 230 * k);
    y += 230 * k + 40 * k;
    const more = [h.mrGain != null ? { v: (h.mrGain > 0 ? '+' : '') + h.mrGain, label: 'Mastery Ranks' } : null, h.maxed != null ? { v: yearNum(h.maxed), label: 'Items mastered' } : null, h.newItems != null ? { v: yearNum(h.newItems), label: 'New items' } : null].filter(Boolean);
    if (more.length && H > 1100) { tiles(more, y, 170 * k); y += 210 * k; }
    const ch = Math.min(300 * k, H - y - 160 * k);
    if (r.frames.length) { await covers(r.frames.slice(0, 5), y + 40 * k, ch, 'Most played Warframes: by % of mission time'); y += 40 * k + 24 * k + ch + 80 * k; }
    // The tall picture has room for the weapons and the year in a sentence.
    if (H - y > 520 * k && r.weapons.length) { await covers(r.weapons.slice(0, 5), y + 40 * k, 300 * k, 'Most used weapons'); y += 40 * k + 24 * k + 300 * k + 80 * k; }
    if (H - y > 160 * k && r.sentence) { x.textAlign = 'center'; x.fillStyle = c.accent; x.font = font(40, '700'); x.fillText(fit(r.sentence, W - 2 * pad), W / 2, y + 60 * k); x.textAlign = 'left'; }
  } else if (part === 'top') {
    x.fillStyle = c.text; x.font = font(34, '700'); x.fillText('Most played Warframes', pad, y); y += 20 * k;
    await covers(r.top, y + 30 * k, Math.min(420 * k, H - y - 330 * k), '');
    if (r.weapons.length && H - y > 700 * k) await covers(r.weapons.slice(0, 5), H - 330 * k, 220 * k, 'Weapons');
  } else if (part === 'months') {
    x.fillStyle = c.text; x.font = font(34, '700'); x.fillText('Hours by month', pad, y);
    const useMissions = r.months.some(m => m.missionHours > 0);
    bars(r.months.map(m => ({ label: m.label, value: useMissions ? m.missionHours : (m.gameHours || 0) })), y + 40 * k, H - y - 160 * k, series[0]);
  } else if (part === 'streak' && r.streak) {
    x.fillStyle = c.text; x.font = font(200, '800'); x.textAlign = 'center'; x.fillText(String(r.streak.days), W / 2, y + 220 * k);
    x.font = font(40, '700'); x.fillText('day streak', W / 2, y + 290 * k);
    const ticks = Math.min(r.streak.days, 120), tw = (W - 2 * pad) / Math.max(1, ticks);
    x.fillStyle = c.accent; for (let i = 0; i < ticks; i++) x.fillRect(pad + i * tw, y + 360 * k, Math.max(2, tw * 0.4), 50 * k);
    x.fillStyle = c.dim; x.font = font(24);
    x.textAlign = 'left'; x.fillText(new Date(r.streak.from).toLocaleDateString(PantheonFormat.locale(), { day: 'numeric', month: 'long' }), pad, y + 450 * k);
    x.textAlign = 'right'; x.fillText(new Date(r.streak.to).toLocaleDateString(PantheonFormat.locale(), { day: 'numeric', month: 'long' }), W - pad, y + 450 * k); x.textAlign = 'left';
  } else if (/^frame:/.test(part)) {
    const f = r.top.find(q => 'frame:' + q.itemId === part) || r.top[0];
    if (f) {
      const img = await yearLoadImage(yearPicUrl(f.itemId)), s = Math.min(360 * k, H * 0.35);
      if (img) x.drawImage(img, pad, y, s, s);
      x.fillStyle = c.text; x.font = font(56, '800'); x.fillText(fit(f.name, W - 3 * pad - s), pad * 2 + s, y + 70 * k);
      const nums = [[yearPct(f.share), 'of mission time'], [f.missions.toLocaleString(PantheonFormat.locale()), 'missions'], [String(f.streak ? f.streak.days : 0), 'day streak']];
      nums.forEach((n, i) => { const nx = pad * 2 + s, ny = y + 150 * k + i * 70 * k; x.fillStyle = c.accent; x.font = font(44, '800'); x.fillText(n[0], nx, ny); const w = x.measureText(n[0]).width; x.fillStyle = c.dim; x.font = font(26); x.fillText(n[1], nx + w + 16 * k, ny); });
      y += s + 60 * k;
      bars(f.months.map((ms, i) => ({ label: PantheonYear.MONTHS[i].slice(0, 1), value: ms })), y, H - y - 140 * k, series[0]);
    }
  }
  // The foot.
  x.fillStyle = c.dim; x.font = font(22); x.textAlign = 'right'; x.fillText('Made with Pantheon', W - pad, H - 30 * k); x.textAlign = 'left';
  return canvas;
}

async function openYearShare(part) {
  const r = yearReviewFor(yearView.offset);
  if (typeof shareDefaultName === 'function' && yearView.name === null) yearView.name = (await shareDefaultName()) || '';
  const dlg = el('dialog', { class: 'share-dialog', 'aria-label': 'Share your year in review' }), close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const canvas = el('canvas', { class: 'share-preview', role: 'img', 'aria-label': 'The picture that will be saved' }), status = el('p', { class: 'share-status', role: 'status' });
  const name = el('input', { class: 'field', type: 'text', maxlength: '40', value: yearView.name || '', 'aria-label': 'Your in-game name' });
  const sizes = el('select', { class: 'field', 'aria-label': 'Picture size' }, ...Object.entries(YEAR_SIZES).map(([v, s]) => el('option', Object.assign({ value: v }, yearShare.size === v ? { selected: '' } : {}), s[2])));
  let drawing = 0;
  const draw = async () => { const me = ++drawing; status.textContent = 'Drawing\u2026'; await drawYearCard(canvas, r, yearShare.size, part, PantheonAccountShare.cleanName(name.value)); if (me === drawing) status.textContent = ''; };
  sizes.addEventListener('change', () => { yearShare.size = sizes.value; draw(); });
  name.addEventListener('input', () => { yearView.name = PantheonAccountShare.cleanName(name.value); draw(); });
  const save = () => new Promise(res => canvas.toBlob(res, 'image/png')).then(b => friendsSaveBlob(b, PantheonAccountShare.fileStem(name.value).replace(/-pantheon$/, '') + '-year-' + r.year + (part === 'summary' ? '' : '-' + part.replace(/[^a-z]/g, '')) + '.png', 'Picture', 'image/png', '.png'))
    .then(how => { status.textContent = how === 'cancelled' ? '' : how === 'downloaded' ? 'Saved in your Downloads folder.' : 'Saved.'; }).catch(e => { status.textContent = 'Could not save: ' + ((e && e.message) || e); });
  dlg.append(el('div', { class: 'share-box' },
    el('div', { class: 'share-head' }, el('h2', {}, 'Share your year in review'), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: close }, 'Close')),
    el('label', { class: 'share-name' }, el('span', {}, 'In-game name'), name),
    el('label', { class: 'share-name' }, el('span', {}, 'Size'), sizes),
    canvas,
    el('div', { class: 'row-actions share-buttons' }, el('button', { class: 'btn btn-main', type: 'button', onclick: save }, 'Save picture')),
    status,
    el('p', { class: 'dim' }, 'Totals, names and shares only. To send your whole review to a friend\'s Pantheon, use "Share my account" in Muninn and pick "Year in review" under Stats from Janus.')));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  draw();
}

// Home, from 15 December to the end of January: one line when last year's (or this year's) review is ready, until
// the tab has been opened for that year.
function yearHomeLine() {
  if (typeof account === 'undefined' || !account || typeof PantheonYear === 'undefined') return null;
  const now = new Date(), y = now.getMonth() === 11 && now.getDate() >= 15 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : null;
  if (y == null) return null;
  let seen = null; try { seen = localStorage.getItem('pantheon.yearReviewSeen'); } catch (e) { }
  if (seen === String(y)) return null;
  return el('p', { class: 'yr-home-line' }, 'Your ' + y + ' in review is ready. ', el('a', { href: '#', onclick: e => { e.preventDefault(); yearView.offset = now.getFullYear() - y; PantheonBlocks.rememberTab('janus', 'review'); show('janus'); } }, 'See your year'));
}
function yearMarkSeen() { try { localStorage.setItem('pantheon.yearReviewSeen', String(new Date().getFullYear() - yearView.offset)); } catch (e) { } }
