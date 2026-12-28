// The game's DEEP ARCHIMEDEA and TEMPORAL ARCHIMEDEA screens as Kairos's Archimedea tab (from Muninn 2026-12-18; s58, plan 39; seen in the
// running game on 2026-12-08: pantheon-notes/design/archimedea-in-game.md, captures in archimedea-compare/). Both
// screens are built alike: INDIVIDUAL PARAMETERS (the loadout rows and the Personal Modifiers) on the left, the three
// MISSIONS (Temporal: MISSIONS & PEELY PIX) beside them, the conditions and restrictions under them, the RESEARCH
// POINTS bar across the bottom, SEARCH PULSES and UNLOCK on the right.
//
// Laid out on the 1920 x 1080 stage of the other game screens (game-helminth.js: ghPos, ghFit). The game, measured on
// a wide screen, anchors its panels left: they keep the game's pixels; the right-hand column moves in by 640.
// The game's own icons are cut from captures of these screens (app/img/archimedea, sources.json there: the mission
// glyphs, the Elite sigil, the clock, the info mark, the restriction icons, the reward chests, the Peely Pix slot, the
// crest); four mission glyphs not yet seen in the game are cut the same way from the WARFRAME Wiki's screenshots. The
// reward items are the game's pictures of them (DE's picture list). The rest is drawn (CSS and SVG). The timings of every hover, the opening and the bar's fire were measured
// frame by frame (about 72 frames a second) and are in app/css/archimedea.css.
// Pantheon unlocks nothing: the Elite bar, the modifier and loadout diamonds only count the points the way the game
// does; UNLOCK and the Peely Pix slots say what the game would do.
// Under the game's screen, Pantheon's own two parts (archimedeaBelow): what next week can bring, as odds, and your past setups.
// Reads: Kairos's world view (archimedea), PantheonArchimedea, and /api/account/archimedea-weeks for the past setups.
'use strict';

const archimedeaState = { kind: 'CT_LAB', elite: true, mods: { CT_LAB: [], CT_HEX: [] }, loadout: { CT_LAB: [], CT_HEX: [] }, open: true, note: null };
const AR_RIGHT = -640;                   // the right-hand column's move from the wide capture to the stage's 1920
const arBarX = p => 99 + 24.16 * p;     // a points value's place on the bar (measured: 5 at x 220, 37 at x 993)

function arLeft(ms) { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
function arWorld() { return typeof kairosWorld !== 'undefined' && kairosWorld && kairosWorld.world ? kairosWorld.world : null; }
const arSvg = (markup, cls) => ghSvg(markup, cls);
const arDiamond = (cls) => arSvg('<svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 2 L22 12 L12 22 L2 12z" fill="none" stroke="currentColor" stroke-width="1.6"/><path class="ar-dia-fill" d="M12 7 L17 12 L12 17 L7 12z"/></svg>', 'ar-dia ' + (cls || ''));
const AR_IMG = '/img/archimedea/';
const arImg = (name, cls) => el('img', { class: 'ar-img ' + (cls || ''), src: pictureStamp(AR_IMG + name + '.png'), alt: '', draggable: 'false' });
const arClock = () => arImg('clock', 'ar-clock');
const arInfo = () => arImg('info', 'ar-info');

// Where each mission glyph sits in its box: its picture's top left from the box's outer corner, as measured in the
// captures (less the 1 px border when placed). The game keeps the glyph in a slot at the top of the box, so a taller
// box does not move it.
const AR_GLYPH_AT = { mask: [44, 6], star: [42, 12], ring: [41, 7], survival: [58, 11], alchemy: [41, 11], disruption: [58, 11],
  cat: [44, 6], scrub: [56, 25], tower: [45, 20], 'exterminate-hex': [47, 25] };
// A reward pool's chest by its points, as the game shows them: red up to 15, gold from 20, purple at 34.
const arChest = p => p >= 34 ? 'chest-purple' : p >= 20 ? 'chest-gold' : 'chest-red';
// The loadout rows' grey silhouettes (the game greys the week's items it does not show the owner owning).
const AR_ITEMS = {
  Warframe: '<path d="M30 6 a7 7 0 1 1 0.1 0 M22 22 H38 L42 52 L36 52 L34 86 H26 L24 52 L18 52Z" fill="#7d8796"/>',
  Primary: '<path d="M4 40 H70 L74 34 H86 V44 H60 L54 56 H44 L48 44 H4Z" fill="#7d8796"/>',
  Secondary: '<path d="M14 30 H66 V40 H40 L34 60 H22 L28 40 H14Z" fill="#7d8796"/>',
  Melee: '<path d="M10 70 L66 14 L72 20 L16 76Z M8 72 L18 82 M60 16 L74 4" stroke="#7d8796" stroke-width="5" fill="#7d8796"/>'
};

// (s58) This player's Archimedea setups as the game's log wrote them (the helper's /api/eelog: conquests, from every
// kept session; from the sessions themselves with an older helper). Empty when EE.log reading is off or neither
// screen has been opened in the game.
function arSetups() {
  const p = typeof accountPlay !== 'undefined' && accountPlay ? accountPlay : null;
  if (!p) return [];
  if (Array.isArray(p.conquests)) return p.conquests;
  return (p.sessions || []).flatMap(x => (x && Array.isArray(x.conquests)) ? x.conquests : []);
}
const arItemName = id => (typeof kairosItemName === 'function' && kairosItemName(id)) || String(id || '').split('/').pop().replace(/([a-z])([A-Z])/g, '$1 $2');

function archimedeaScreen(redraw) {
  if (typeof PantheonArchimedea === 'undefined') return el('p', { class: 'dim' }, 'The Archimedea screen could not load.');
  if (typeof kairosWorld !== 'undefined' && kairosWorld === null && typeof loadKairosWorld === 'function') loadKairosWorld().then(redraw).catch(() => {});
  const s = archimedeaState;
  const v = PantheonArchimedea.view(arWorld(), s.kind, { elite: s.elite, mods: s.mods[s.kind], loadout: s.loadout[s.kind], setups: arSetups() });
  const temporal = s.kind === 'CT_HEX';
  const stage = el('div', { class: 'gh-stage ar-stage no-names ' + (temporal ? 'ar-temporal' : 'ar-deep') + (s.open ? ' ar-open' : '') });
  if (s.open) setTimeout(() => { s.open = false; }, 600);   // the opening plays once, not on every redraw
  const again = () => redraw();

  // The backdrop: the dark room with the Necraloid's (Kaya's) warm light at the right, and drifting embers.
  stage.append(el('div', { class: 'ar-back', 'aria-hidden': 'true' }), el('div', { class: 'ar-shade', 'aria-hidden': 'true' }));
  if (typeof drSpecks === 'function') { const sp = drSpecks('dr-ember', 22); sp.classList.add('ar-embers'); stage.append(sp); }
  stage.append(el('div', { class: 'ar-blackout', 'aria-hidden': 'true' }));

  // The top row: two small squares, then the title in wide-spaced capitals (it wipes in letter by letter on opening).
  stage.append(ghPos(el('div', { class: 'ar-icons', 'aria-hidden': 'true' }, el('span', {}, '◈'), el('span', {}, '+')), 95, 45, 90, 42),
    ghPos(el('div', { class: 'ar-title-rule', 'aria-hidden': 'true' }), 60, 101, 720, 2));
  const title = el('h2', { class: 'ar-title' });
  [...v.title.toUpperCase()].forEach((ch, i) => { const c = el('span', {}, ch === ' ' ? ' ' : ch); c.style.animationDelay = (0.21 + i * 0.009).toFixed(3) + 's'; title.append(c); });
  stage.append(ghPos(title, 193, 40, 760, 54));
  // Pantheon's own switch between the two screens (the game has them in two places).
  const kindTab = (k, label) => el('button', { class: 'ar-kind' + (s.kind === k ? ' on' : ''), type: 'button', 'aria-pressed': String(s.kind === k),
    onclick: () => { if (s.kind !== k) { s.kind = k; s.open = true; s.note = null; again(); } } }, label);
  stage.append(ghPos(el('div', { class: 'ar-kinds' }, kindTab('CT_LAB', 'DEEP'), kindTab('CT_HEX', 'TEMPORAL')), 980, 34, 300, 36));
  stage.append(ghPos(el('div', { class: 'gh-money ar-money' }, el('span', {}, '¤ ' + Number((typeof account !== 'undefined' && account && account.summary.credits) || 0).toLocaleString(PantheonFormat.locale())), el('span', {}, '◈ ' + Number((typeof account !== 'undefined' && account && account.summary.platinum) || 0).toLocaleString(PantheonFormat.locale()))), 1500, 40, 380, 42));

  arParameters(stage, v, again);
  arMissions(stage, v, temporal, again);
  arConditions(stage, v);
  arPoints(stage, v);
  arPulses(stage, v, temporal, again);
  arTipsKeptIn(stage);
  const fit = el('div', { class: 'gh-fit' }, stage);
  if (ghFitWatch) ghFitWatch.observe(fit); else requestAnimationFrame(() => ghFit(fit));
  return fit;
}

// A tooltip as the game's: a navy slate, a red-orange capitals title, the body in orange and white. It is a child of
// what it explains and fades in on hover (archimedea.css); x and y are from its owner's top left.
function arTip(x, y, w, kids, cls) {
  const t = el('div', { class: 'ar-tip ' + (cls || ''), role: 'tooltip' }, ...kids);
  t.style.left = x + 'px'; if (y != null) t.style.top = y + 'px'; t.style.width = w + 'px';
  return t;
}
const arTipTitle = s => el('div', { class: 'ar-tip-title' }, s);
const arTipRule = () => el('div', { class: 'ar-tip-rule' });
const arTipNote = s => el('p', { class: 'ar-tip-note' }, s);

// ---------- INDIVIDUAL PARAMETERS: the loadout rows and the Personal Modifiers ----------
function arParameters(stage, v, again) {
  const s = archimedeaState;
  stage.append(ghPos(el('div', { class: 'ar-head' }, 'INDIVIDUAL PARAMETERS'), 98, 126, 380, 28));
  const toggle = (list, i) => { const a = list[s.kind], k = a.indexOf(i); if (k < 0) a.push(i); else a.splice(k, 1); again(); };
  v.loadout.forEach((r, i) => {
    const sil = AR_ITEMS[r.row], known = !!(r.items && r.items.length);
    // The week's three suggestions as the game's pictures when its log gave them; the grey silhouettes otherwise.
    const names = known ? r.items.map(arItemName) : [];
    const pics = known ? r.items.map((id, j) => el('span', { class: 'ar-sil-pic' }, gameScreenPic(id, 'l', names[j])))
      : [0, 1, 2].map(() => arSvg('<svg viewBox="0 0 90 90" width="78" height="78">' + sil + '</svg>'));
    const tipBody = known
      ? [el('p', {}, r.row + ': ' + names.join(', ')), r.bonus ? el('p', {}, el('span', { class: 'ar-tip-gold' }, 'Equipped Bonus: '), r.bonus.text + (r.bonus.guessed ? ' [?]' : '')) : null,
        arTipNote('This week\'s items and bonus, from the game\'s log (EE.log) of the screen\'s first opening this week. Click the diamond to count the row as equipped.')].filter(Boolean)
      : [el('p', {}, r.row + ':'), arTipNote('This week\'s items and Equipped Bonus show here once the screen has been opened in the game this week with EE.log reading on: the live game info does not carry them. Click the diamond to count the row as equipped.')];
    const row = el('button', { class: 'ar-load ar-hot ar-hot-mod' + (r.on ? ' on' : '') + (known ? ' ar-load-known' : ''), type: 'button', 'aria-pressed': String(r.on), 'aria-label': r.row + ' loadout' + (known ? ' (' + names.join(', ') + ')' : '') + ': ' + (r.on ? 'counted as equipped' : 'not counted'), onclick: () => toggle(s.loadout, i) },
      el('span', { class: 'ar-sils', 'aria-hidden': 'true' }, ...pics),
      arDiamond('ar-load-dia'),
      arTip(392, -14, 420, [arTipTitle('LOADOUT'), el('p', { class: 'ar-tip-gold' }, 'Equipping one of the following items rewards 1 Research Point per mission completed.'), arTipRule(), ...tipBody], 'ar-tip-mod'));
    stage.append(ghPos(row, 98, 155 + i * 91, 377, 80));
  });
  stage.append(ghPos(el('div', { class: 'ar-rule', 'aria-hidden': 'true' }, el('span', {})), 98, 527, 378, 12));
  const mods = v.modifiers.length ? v.modifiers : [null, null, null, null];
  mods.forEach((m, i) => {
    const row = m ? el('button', { class: 'ar-mod ar-hot ar-hot-mod' + (m.on ? ' on' : ''), type: 'button', 'aria-pressed': String(m.on), onclick: () => toggle(s.mods, i) },
      el('span', { class: 'ar-mod-name' }, m.name + (m.guessed ? ' [?]' : '')), arDiamond('ar-mod-dia'), el('span', { class: 'ar-mod-x', 'aria-hidden': 'true' }),
      arTip(392, -200, 410, [arTipTitle('PERSONAL MODIFIERS'), el('p', { class: 'ar-tip-red' }, m.name), el('p', {}, m.text), arTipRule(),
        el('p', {}, 'Each Personal Modifier grants 1 Research Point per mission completed.')], 'ar-tip-mod'))
      : el('div', { class: 'ar-mod ar-mod-empty' }, el('span', { class: 'ar-mod-name' }, '—'));
    stage.append(ghPos(row, 98, 545 + i * 50, 377, 43));
  });
  stage.append(ghPos(el('div', { class: 'ar-rule', 'aria-hidden': 'true' }, el('span', {})), 98, 750, 378, 12));
}

// (2026-12-19, display audit) A tip is moved, the first time its owner is pointed at or focused, to lie inside the
// 1920 x 1080 stage: placed beside its owner, a tip low on the screen (the Restrictions' and the Search Pulses') ran
// 210 px past the stage's foot, where the stage cut it off. The tip has its size while hidden, so it is measured then.
function arTipKeep(stage, tip) {
  const box = stage.getBoundingClientRect(), k = box.width / 1920;
  if (!(k > 0)) return;
  const r = tip.getBoundingClientRect(), m = 8;
  const bottom = (r.bottom - box.top) / k, top = (r.top - box.top) / k, right = (r.right - box.left) / k, left = (r.left - box.left) / k;
  const dy = bottom > 1080 - m ? Math.max(1080 - m - bottom, m - top) : top < m ? m - top : 0;
  const dx = right > 1920 - m ? Math.max(1920 - m - right, m - left) : left < m ? m - left : 0;
  // (bug hunt 5) a tip anchored by its bottom (the reward tip) is moved by its top: its bottom let go, or it would
  // stretch instead of move
  if (dy) { tip.style.top = (parseFloat(tip.style.top || getComputedStyle(tip).top) || 0) + dy + 'px'; tip.style.bottom = 'auto'; }
  if (dx) tip.style.left = (parseFloat(tip.style.left || getComputedStyle(tip).left) || 0) + dx + 'px';
}
function arTipsKeptIn(stage) {
  const keep = e => {
    const hot = e.target && e.target.closest ? e.target.closest('.ar-hot, button') : null, tip = hot ? hot.querySelector(':scope > .ar-tip') : null;
    if (!tip || tip.dataset.kept) return;
    tip.dataset.kept = '1';
    arTipKeep(stage, tip);
  };
  stage.addEventListener('pointerover', keep);
  stage.addEventListener('focusin', keep);
}

// ---------- MISSIONS: the Elite bar, the three missions and their line of diamonds ----------
function arMissions(stage, v, temporal, again) {
  const s = archimedeaState, kind = temporal ? 'Temporal' : 'Deep';
  const w = temporal ? 542 : 548, right = temporal ? 1162 : 1038;
  stage.append(ghPos(el('div', { class: 'ar-head' }, temporal ? 'MISSIONS & PEELY PIX' : 'MISSIONS'), 490, 126, 400, 28));
  const elite = el('button', { class: 'ar-elite ar-hot' + (s.elite ? ' on' : ''), type: 'button', 'aria-pressed': String(s.elite), onclick: () => { s.elite = !s.elite; again(); } },
    arImg('elite', 'ar-elite-sigil'),
    el('span', {}, 'Elite Archimedea'), arDiamond('ar-elite-dia'),
    arTip(right - 490 + 30, -100, 420, [arTipTitle('ELITE ARCHIMEDEA'), el('p', {}, 'Adds an additional Risk Variable to each Mission while increasing enemy level. This yields more Research Points per mission, putting the highest Reward Pools within reach.'),
      arTipNote(s.elite ? 'Counted: click to see the missions without it.' : 'Not counted: click to add it.')], 'ar-tip-mis'));
  stage.append(ghPos(elite, 490, 153, right - 490, 42));
  if (!v.missions.length) {
    stage.append(ghPos(el('p', { class: 'ar-empty' }, v.known ? 'No missions this week.' : 'This week\'s missions show once the live game info is read (Kairos).'), 520, 240, 480));
    return;
  }
  // Measured: Deep's boxes are 147, 132 and 138 tall (the first has a wrapped line); Temporal's are 130 each.
  const tops = temporal ? [205, 343, 481] : [205, 360, 502], hs = temporal ? [130, 130, 130] : [147, 132, 138];
  stage.append(ghPos(el('div', { class: 'ar-spine', 'aria-hidden': 'true' }), 511, 205, 2, tops[2] + hs[2] - 205));
  v.missions.forEach((m, i) => {
    const lines = [];
    if (m.deviation) lines.push(el('div', { class: 'ar-line' }, el('span', { class: 'ar-lab' }, 'Deviation: '), el('span', { class: 'ar-val' }, m.deviation.name + (m.deviation.guessed ? ' [?]' : ''))));
    for (const r of m.risks) lines.push(el('div', { class: 'ar-line' }, el('span', { class: 'ar-lab' }, 'Risk Variable: '), el('span', { class: 'ar-val' }, r.name + (r.guessed ? ' [?]' : ''))));
    const desc = [m.deviation, ...m.risks].filter(Boolean).flatMap(c => [el('p', { class: 'ar-tip-red' }, c.name), el('p', {}, c.text)]);
    const box = el('div', { class: 'ar-mission ar-hot', tabindex: '0' },
      el('span', { class: 'ar-glyph', 'aria-hidden': 'true' }, ...(AR_GLYPH_AT[m.mode.icon] ? [(() => { const g = arImg('glyph-' + m.mode.icon); g.style.left = (AR_GLYPH_AT[m.mode.icon][0] - 1) + 'px'; g.style.top = (AR_GLYPH_AT[m.mode.icon][1] - 1) + 'px'; return g; })()] : [])),
      el('div', { class: 'ar-mtext' }, el('div', { class: 'ar-mode' }, m.mode.name.toUpperCase() + (m.mode.guessed ? ' [?]' : '')), ...lines),
      arTip(right - 490 + 10, 23, 427, [arTipTitle('MISSION ' + m.n + ': ' + m.mode.name.toUpperCase()),
        el('p', { class: 'ar-tip-gold' }, 'ⓘ ' + kind + ' Archimedea Missions are played in sequence, with no opportunity to switch Loadouts.'),
        el('p', { class: 'ar-tip-gold' }, 'Research Points granted for completing this mission: ' + m.points),
        ...(temporal ? [arTipNote('The protoframes who join this mission are shown in the game only.')] : []), arTipRule(), ...desc], 'ar-tip-mis'));
    stage.append(ghPos(box, 490, tops[i], w - 3, hs[i]));
    stage.append(ghPos(el('span', { class: 'ar-node', 'aria-hidden': 'true' }), 503, tops[i] + hs[i] / 2 - 9, 18, 18));
    if (temporal) {
      const slot = el('button', { class: 'ar-pix', type: 'button', 'aria-label': 'Peely Pix for mission ' + m.n, onclick: () => { s.note = 'Pantheon picks no Peely Pix: in the game, Select puts one of your Peely Pix on this mission.'; again(); } },
        arImg('pix-slot', 'ar-pix-img'),
        el('span', {}, 'Select'));
      stage.append(ghPos(slot, 1042, tops[i], 126, hs[i]));
    }
  });
}

// ---------- under the missions: the week's countdown, the enemy level and the restrictions ----------
function arConditions(stage, v) {
  // The game moves RESTRICTIONS right when the screen's name is longer (Temporal), keeping the name on one line.
  const wide = v.id === 'temporal', rx = wide ? 826 : 766, lx = wide ? 805 : 743, y = wide ? 622 : 640;
  const left = v.to ? arLeft(v.to - Date.now()) : '—';
  stage.append(ghPos(el('div', { class: 'ar-cond' }, el('div', { class: 'ar-cond-head' }, v.title.toUpperCase()), el('div', { class: 'ar-cond-gold' }, 'Conditions refresh in:'),
    el('div', { class: 'ar-cond-red' }, arClock(), left),
    el('div', { class: 'ar-cond-head ar-gap' }, 'ENEMY LEVEL:'), el('div', { class: 'ar-cond-red ar-level' }, v.level || 'Shown in the game')), 500, y, 300, 170));
  const box = el('div', { class: 'ar-restr' }, el('div', { class: 'ar-cond-head' }, 'RESTRICTIONS'));
  for (const r of v.restrictions) {
    box.append(el('div', { class: 'ar-restr-row ar-hot', tabindex: '0' }, arImg('restr-' + r.icon, 'ar-restr-img'), el('span', {}, r.name),
      arTip(250, -40, 430, [arTipTitle(r.name.toUpperCase()), ...r.parts.flatMap(p => (p[0] ? [el('p', { class: 'ar-tip-red' }, p[0].toUpperCase())] : []).concat([el('p', {}, p[1])]))], 'ar-tip-mis')));
  }
  stage.append(ghPos(box, rx, y, 300, 170));
  stage.append(ghPos(el('div', { class: 'ar-vline', 'aria-hidden': 'true' }), lx, y + 5, 2, 150));
}

// ---------- RESEARCH POINTS: the fire bar and the rewards along it ----------
function arPoints(stage, v) {
  const head = el('div', { class: 'ar-head ar-rp ar-hot', tabindex: '0' }, 'RESEARCH POINTS ', arInfo(),
    arTip(256, -256, 410, [arTipTitle('RESEARCH POINTS'), el('p', { class: 'ar-tip-gold' }, 'Potential Research Points (if all 3 missions are completed): ' + v.potential), arTipRule(),
      el('p', {}, 'Equipping indicated Loadout, and enabling Personal Modifiers and Elite Archimedea increases potential Research Points. Higher values unlock additional reward pools.'),
      el('p', {}, 'Rewards are granted at the end of each successful ' + v.title + ' mission.')], 'ar-tip-mis'));
  stage.append(ghPos(head, 93, v.id === 'temporal' ? 782 : 799, 300, 30));   // measured: Temporal's label sits 17 px higher
  const bar = el('div', { class: 'ar-bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(v.barMax), 'aria-valuenow': String(v.potential), 'aria-label': 'Potential Research Points' },
    el('span', { class: 'ar-bar-fill' }));
  bar.firstChild.style.width = Math.max(0, arBarX(Math.min(v.potential, 42)) - 99) + 'px';
  stage.append(ghPos(bar, 99, 838, 1021, 18));
  stage.append(ghPos(el('span', { class: 'ar-bar-cap', 'aria-hidden': 'true' }), 76, 832, 24, 30));
  for (const r of v.ladder) {
    const x = Math.round(arBarX(r.points));
    const kids = [arTipTitle(r.kind === 'pool' ? 'REWARD POOL' : r.name.toUpperCase())];
    if (r.kind === 'pool') {
      kids.push(el('p', {}, 'Complete ' + v.title + ' with at least ', el('span', { class: 'ar-red' }, String(r.points)), ' Research Points to receive one of the following:'), el('p', { class: 'ar-tip-red' }, 'POSSIBLE REWARDS'));
      for (const [k, label] of [['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare']]) {
        if (!r.pool[k].length) continue;
        kids.push(el('div', { class: 'ar-tip-rar ar-' + k }, label), ...r.pool[k].map(n => el('div', { class: 'ar-tip-item' }, n)));
      }
    } else kids.push(el('p', {}, r.text));
    const icon = el('div', { class: 'ar-reward ar-hot ar-hot-rew' + (r.reached ? ' on' : ''), tabindex: '0' },
      el('span', { class: 'ar-tick', 'aria-hidden': 'true' }), arRewardIcon(r), el('span', { class: 'ar-rnum' }, String(r.points)),
      arTip(44, null, 410, kids, 'ar-tip-rew'));   // anchored by its bottom (archimedea.css), as the game keeps it on screen
    stage.append(ghPos(icon, x - 26, 824, 52, 120));
  }
}
// A reward's picture: the game's chest for a pool (the red one carries its own glow, as cut), the item's own picture
// otherwise (the game's, by its id; a blank of the same size when it cannot be had).
function arRewardIcon(r) {
  if (r.kind === 'pool') { const c = arChest(r.points); return el('span', { class: 'ar-ricon' + (c === 'chest-red' ? ' ar-baked' : '') }, arImg(c)); }
  return el('span', { class: 'ar-ricon ar-ricon-item' }, r.id && typeof gameScreenPic === 'function' ? gameScreenPic(r.id, 'm', r.name) : el('span', {}, ''));
}

// ---------- SEARCH PULSES and UNLOCK, on the right ----------
function arPulses(stage, v, temporal, again) {
  const s = archimedeaState, x = 2008 + AR_RIGHT;
  // The crest, cut from the game at 2010,670 of the capture (its middle is hidden by the text's shadow there too).
  stage.append(ghPos(el('div', { class: 'ar-crest', 'aria-hidden': 'true' }, arImg('crest')), 2010 + AR_RIGHT, 670, 380, 310));
  stage.append(ghPos(el('div', { class: 'ar-pulses-shade', 'aria-hidden': 'true' }), x - 40, 770, 380, 110));
  stage.append(ghPos(el('div', { class: 'ar-pulses' }, el('div', { class: 'ar-cond-head' }, 'SEARCH PULSES'), el('div', { class: 'ar-cond-gold' }, 'Refresh in: ', el('span', { class: 'ar-red' }, arClock(), v.to ? arLeft(v.to - Date.now()) : '—'))), x - 20, 798, 340, 60));
  const unlock = el('button', { class: 'ar-unlock', type: 'button', onmouseleave: e => { e.currentTarget.classList.remove('left'); void e.currentTarget.offsetWidth; e.currentTarget.classList.add('left'); },
    onclick: () => { s.note = 'Pantheon unlocks nothing: in the game, UNLOCK spends a Search Pulse and starts the first mission' + (temporal ? ' (Kaya warns you once it starts).' : '.'); again(); } },
    el('span', { class: 'ar-unlock-glow', 'aria-hidden': 'true' }), el('span', { class: 'ar-unlock-label' }, 'UNLOCK'));
  stage.append(ghPos(unlock, x, 875, 303, 52));
  if (s.note) stage.append(ghPos(el('p', { class: 'ar-note', role: 'status' }, s.note), x - 60, 940, 420));
  stage.append(ghPos(el('div', { class: 'ar-foot', 'aria-hidden': 'true' }, arInfo(), el('span', {}, 'TUTORIAL'), el('span', {}, 'EXIT')), 2204 + AR_RIGHT, 990, 260, 30));
  stage.append(ghPos(el('p', { class: 'ar-where' }, 'In the game: ' + v.place + '. Search Pulses left are shown there.'), x - 60, 1030, 420));
}

// ---------- under the screen: what next week can bring, and your past setups ----------
const arPast = { key: null, rows: [], problem: null };   // the kept weeks of the account last asked for
// The two parts for the Archimedea shown above. redraw: Kairos's own, called once the kept weeks have come.
function archimedeaBelow(redraw) {
  if (typeof PantheonArchimedea === 'undefined') return [];
  const kind = archimedeaState.kind, now = Date.now(), n = PantheonArchimedea.nextWeek(kind, now), day = ms => new Date(ms).toLocaleDateString(PantheonFormat.locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const title = PantheonArchimedea.KINDS[kind].title, r = n.risks, out = [];
  const table = el('table', { class: 'data ar-odds' }, el('tr', {}, el('th', {}, 'Mission'), el('th', {}, 'Chance'), el('th', {}, 'With one of these deviations')),
    ...n.missions.map(m => el('tr', {}, el('td', {}, m.name + (m.last ? ' (third mission only)' : '')), el('td', {}, 'about ' + m.percent + '%'), el('td', {}, m.deviations.join(', ')))));
  out.push(el('section', { class: 'section ar-next' }, el('h2', {}, 'What next week can bring'),
    el('p', {}, title + ' changes on ' + day(n.from) + ' (00:00 UTC). The game draws each week anew, so nobody can know it before then. These are the chances, from the last ' + n.weeks + ' weeks on record.'),
    el('div', { class: 'table-wrap' }, table),
    el('p', {}, el('strong', {}, 'Risks. '), 'Any of these is about as likely as the next: ' + r.any.join(', ') + '.',
      r.season ? ' ' + r.season + ' can come too, as the 1999 calendar will be in ' + n.season + '; ' + r.notNext.map(x => x.name).join(', ') + ' can\'t.' : '',
      r.normalOnly.length ? ' ' + r.normalOnly.join(', ') + ' can come too, but never as the extra risk of Elite.' : ''),
    el('p', {}, el('strong', {}, 'Personal Modifiers. '), 'Four different ones of ' + n.modifiers.names.length + ', so about ' + n.modifiers.percent + '% for each: ' + n.modifiers.names.join(', ') + '.'),
    el('p', { class: 'dim' }, 'Elite has the same deviation and risk as the normal mission, and one more risk. Your suggested gear and bonuses are drawn for you alone, and are known once you open the screen in the game.')));
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null, key = meta && meta.key;
  if (!key) return out;
  if (arPast.key !== key) {
    Object.assign(arPast, { key, rows: [], problem: null });
    api('/api/account/archimedea-weeks?key=' + key).then(a => { if (arPast.key === key) arPast.rows = (a && a.rows) || []; }, e => { if (arPast.key === key) arPast.problem = plainProblem('Couldn\'t read your past weeks.', e); })
      .then(() => { if (arPast.key === key && redraw && (arPast.rows.length || arPast.problem)) redraw(); });
  }
  const past = PantheonArchimedea.pastSetups([...arPast.rows, ...arSetups()], kind, now);
  out.push(el('section', { class: 'section ar-past' }, el('h2', {}, 'Your past weeks'),
    arPast.problem ? plainStatus(arPast.problem) : null,
    past.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Week of'), ...PantheonArchimedea.LOADOUT_ROWS.map(x => el('th', {}, x))),
      ...past.slice(0, 26).map(w => el('tr', {}, el('td', {}, day(w.from)), ...w.rows.map(x => el('td', {}, x.items.map(arItemName).join(', ') || 'Not known', x.bonus ? el('div', { class: 'dim' }, x.bonus.text + (x.bonus.guessed ? ' [?]' : '')) : null))))))
      : el('p', { class: 'dim' }, 'None yet. With EE.log reading on, open ' + title + ' in the game once a week: Pantheon keeps the gear and bonuses it gave you.')));
  return out;
}
