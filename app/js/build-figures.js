// Pantheon page parts for the Build page's three main figures (redesign pilot, s57): the hero cards (Arsenal damage,
// damage on the target, ramped damage on the target), the chips saying what each one counts, and the ramp curve.
// Draws only from numbers PantheonLadder.primary worked out (app/js/engine/ladder.js). Sends nothing anywhere.
'use strict';

// A number as the hero cards write it: whole numbers with thousands marks, "12.3k" from ten thousand up.
function figureText(n) {
  if (n == null || !isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k';
  return Math.round(n).toLocaleString(PantheonFormat.locale());
}

// The chips under a figure: every thing a figure can count, ticked, crossed or with its words ("as set", "all on").
function countChips(includes) {
  return el('ul', { class: 'counts', 'aria-label': 'What this figure counts' }, ...PantheonLadder.INCLUDES.map(i => {
    const word = includes[i.key] || 'no', state = word === 'yes' ? 'yes' : word === 'no' ? 'no' : 'part';
    return el('li', { class: 'count-chip', 'data-state': state, 'aria-description': i.label + ': ' + (state === 'yes' ? 'counted' : state === 'no' ? 'not counted' : word) }, i.label + (state === 'part' ? ' (' + word + ')' : ''));
  }));
}

// The triggered effects a figure counted, by name (the owner: each figure must say what it counts, conditionals
// included): "Counted: Galvanized Chamber (On Kill, 5 of 5)...", and the ones left out until a setting is ticked.
// One that gives two bonuses (Arcane Thermodynamic: Heat and Cold) is in the list once for each, and is named once.
function triggeredLine(figure, f) {
  const list = f.triggered || [], left = f.waiting || [];
  const one = x => x.name + ' (' + String(x.trigger || 'triggered').replace(/^On /, 'on ') + (x.of > 1 ? ', ' + (x.stacks >= x.of ? 'all ' + x.of + ' stacks' : x.stacks + ' of ' + x.of + ' stacks') : '') + ')';
  const words = figure === 'arsenal' ? 'No triggered effects: the Arsenal counts none.'
    : list.length ? 'Triggered effects counted: ' + [...new Set(list.map(one))].join(', ') + '.' : 'No triggered effects counted.';
  return el('p', { class: 'hero-sub hero-triggered' }, words + (left.length ? ' Left out until ticked under Target and conditions on the Mods tab: ' + left.map(x => x.mod).join(', ') + '.' : ''));
}

// The ramp curve: damage a second, second by second, with a dashed mark where it reached 90% of its final rate.
function rampCurveSvg(curve, rampTime) {
  if (!curve || curve.length < 2) return null;
  const NS = 'http://www.w3.org/2000/svg', W = 300, H = 46;
  const top = Math.max(1e-9, ...curve.map(c => c.rate)), end = curve[curve.length - 1].t;
  const x = t => (t / end) * W, y = v => H - 2 - (v / top) * (H - 6);
  const pts = [[0, y(0)]].concat(curve.map(c => [x(c.t), y(c.rate)]));
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = mk('svg', { class: 'ramp-curve', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Damage a second over the first ' + end + ' seconds of the fight' + (rampTime ? '; 90% of the full rate after ' + rampTime + ' s' : '') });
  svg.append(mk('path', { class: 'ramp-area', d: line + ' L' + W + ' ' + H + ' L0 ' + H + ' Z' }), mk('path', { class: 'ramp-line', d: line }));
  if (rampTime) svg.append(mk('line', { class: 'ramp-mark', x1: x(rampTime).toFixed(1), x2: x(rampTime).toFixed(1), y1: '0', y2: String(H) }));
  const title = mk('title', {}); title.textContent = svg.getAttribute('aria-label'); svg.append(title);
  return svg;
}

// The three hero cards. p: PantheonLadder.primary's result; t: { name, level, steelPath } of the target, or null.
// o.compact: without the chips (the Mods view, where the cards sit under the build and the chips are on Damage).
function heroFigures(p, t, o) {
  const opt = o || {};
  const who = t ? t.name + ' · level ' + t.level + (t.steelPath ? ' · Steel Path' : '') : '';
  const card = (figure, kicker, f, sub, extra) => el('section', { class: 'hero-card' + (f ? '' : ' hero-none'), 'data-figure': figure },
    el('div', { class: 'hero-kicker' }, kicker),
    el('div', { class: 'hero-num' }, el('b', {}, f ? figureText(f.value) : '—'), el('span', {}, f ? 'damage a second' : '')),
    sub ? el('div', { class: 'hero-sub' }, sub) : null, ...(extra || []), f && !opt.compact ? countChips(f.includes) : null, f && !opt.compact ? triggeredLine(figure, f) : null);
  if (!p) return el('div', { class: 'hero' }, el('p', { class: 'dim' }, 'The figures could not be worked out for this build.'));
  const a = p.arsenal, g = p.target, r = p.ramp;
  // (s57) A beast's claws: how often a beast attacks is in neither the game data nor the wiki, so the figures count
  // one attack a second.
  const claws = opt.claws ? el('p', { class: 'hero-sub hero-claws', role: 'note' }, 'A beast\'s claws: how often it attacks is in neither the game data nor the WARFRAME Wiki, so these figures count one attack a second. Read each as damage an attack; the game\'s Arsenal lists the claws\' numbers for one hit.') : null;
  return el('div', { class: 'hero', role: 'group', 'aria-label': 'The three main damage figures' }, claws,
    card('arsenal', 'Arsenal damage', a, 'As the game’s Arsenal counts the build: nothing triggered, no enemy. One shot ' + figureText(a.perShot) + ' before critical hits.'),
    card('target', t ? 'On ' + who : 'On a target', g, g ? 'Hits only, with your settings. Kills it in ' + (g.ttk < 10 ? g.ttk.toFixed(1) : Math.round(g.ttk)) + ' s without status or reloads.' : 'Pick a target enemy under “Target and conditions” on the Mods tab.'),
    card('ramp', t ? 'Ramped on ' + who : 'Ramped on a target', r, r ? 'After ' + r.seconds + ' s of firing at one enemy that has not died: every conditional up, status stacked, reloads counted. ' + Math.round(r.statusShare * 100) + '% from status effects' + (r.rampTime ? '; 90% of it reached after ' + r.rampTime + ' s' : '') + '.' : (g ? 'The status fight is not available.' : 'Pick a target enemy to see it.'),
      r ? [rampCurveSvg(r.curve, r.rampTime), opt.onRampLength ? rampLengthPicker(r.seconds, opt.onRampLength) : null] : []));
}

// The ramp fight's length (the owner, 2026-12-02: "make the ramp length selectable, default 30 s"): one button a
// length, the one in use pressed. onPick(seconds).
function rampLengthPicker(seconds, onPick) {
  return el('div', { class: 'ramp-pick', role: 'group', 'aria-label': 'How long the ramp fight runs' },
    el('span', { class: 'ramp-pick-label' }, 'Fight length'),
    ...PantheonLadder.RAMP_CHOICES.map(s => el('button', { class: 'ramp-pick-btn', type: 'button', 'aria-pressed': String(s === seconds), 'aria-description': 'Work the ramped figure out over ' + s + ' seconds of firing' + (s === PantheonLadder.RAMP_SECONDS ? ' (the default)' : ''),
      onclick: () => { if (s !== seconds) onPick(s); } }, s + ' s')));
}
// The ramp length picked, kept in this browser (the default when nothing is kept or the browser keeps nothing).
function rampSecondsKept() { try { return PantheonLadder.rampLength(localStorage.getItem('pantheon.rampSeconds')); } catch (e) { return PantheonLadder.RAMP_SECONDS; } }
function keepRampSeconds(s) { try { localStorage.setItem('pantheon.rampSeconds', String(PantheonLadder.rampLength(s))); } catch (e) { /* kept for this page only */ } }

// Bars under each slot's card for what it adds (redesign, s57): the shared form of the weapon's A / T / R bars, for the
// Warframe's S / E / H and the companion's C / E / H. findSlot(item) gives the slot's node; figs: [{ key (the item's
// share field), abs (its amount field, optional), letter, name, unit (words after an amount: 'a second'), digits }].
// legend: words under the grid. A full bar is 100% of the figure; more stays full, its number says how much.
function slotBars(root, list, figs, findSlot, legend) {
  if (!root) return;
  for (const old of root.querySelectorAll('.slot-shares, .shares-key')) old.remove();
  const amount = (f, v) => (v > 0 ? '+' : v < 0 ? '−' : '') + (Math.abs(v) >= 100 ? Math.round(Math.abs(v)).toLocaleString(PantheonFormat.locale()) : Math.abs(v).toFixed(f.digits == null ? 1 : f.digits));
  for (const s of list) {
    const node = findSlot(s);
    if (!node) continue;
    const rows = figs.filter(f => s[f.key] != null).map(f => {
      const share = s[f.key], words = f.abs != null ? amount(f, s[f.abs]) + (f.short ? f.short : '') : PantheonLadder.shareText(share);
      return el('div', { class: 'slot-share' + (share < -0.0005 ? ' slot-share-neg' : ''), 'data-figure': f.letter, title: f.name + ': ' + (f.abs != null ? amount(f, s[f.abs]) + ' ' + f.unit + ' (' + PantheonLadder.shareText(share) + ')' : PantheonLadder.shareText(share)) + ' with ' + s.name + ' than without it' },
        el('span', {}, f.letter), el('div', { class: 'meter' }, el('i', { style: 'width:' + (Math.min(1, Math.abs(share)) * 100).toFixed(1) + '%' })), el('b', {}, words));
    });
    node.append(el('div', { class: 'slot-shares', role: 'img', 'aria-label': 'What ' + s.name + ' adds: ' + figs.filter(f => s[f.key] != null).map(f => f.name + ' ' + (f.abs != null ? amount(f, s[f.abs]) + ' ' + f.unit : PantheonLadder.shareText(s[f.key]))).join(', ') }, ...rows));
  }
  if (list.length || legend) root.append(el('div', { class: 'shares-key' }, ...figs.map(f => el('span', {}, el('b', {}, f.letter), f.name)), legend ? el('span', {}, legend) : null));
}
