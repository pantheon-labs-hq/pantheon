// Lugh > Breadth (roadmap item 65, feature idea E4): which of the game's systems the account has not used yet and what
// each would open for its builds, with whether it is open to the player yet (the Guided path's unlock table). Uses
// the engine PantheonBreadth, and PantheonUnlocks with the Guided path's table and answers where they are loaded
// (guided-path.js: guidedTableNow, guidedAnswers). Reads `account` (main.js); sends nothing anywhere.
'use strict';

const BREADTH_WORDS = { unused: 'Not used yet', started: 'Started', used: 'In use', unknown: 'Not known' };

function lughBreadthJudged() {
  if (typeof PantheonUnlocks === 'undefined' || typeof guidedTableNow !== 'function') return null;
  const T = guidedTableNow();
  if (!T) return null;
  try { return PantheonUnlocks.evaluate(T, PantheonUnlocks.facts(account), typeof guidedAnswers === 'function' ? guidedAnswers() : {}); } catch (e) { return null; }
}
// Whether a system is open to the player, in words.
function lughBreadthGate(s) {
  if (!s.gate) return 'Yes';
  const g = s.gate;
  if (g.state === 'done' || g.state === 'open') return 'Yes';
  if (g.state === 'ask') return 'Not known' + (g.missing ? ': ' + g.missing : '') + '. Kairos\u2019s Guided path asks.';
  return 'Not yet: ' + (g.missing || g.name);
}
function lughBreadthSource(s) {
  return s.src ? el('a', { href: s.src.url, target: '_blank', rel: 'noopener noreferrer', class: 'dim', title: 'The wiki, read ' + s.src.read + ': \u201c' + s.src.quote + '\u201d' + (s.src.tag === 'V' ? ' (checked on the page)' : '') }, 'wiki') : null;
}

function lughBreadthSection() {
  const out = [el('h2', {}, 'Breadth'), el('p', { class: 'lead' }, 'The game\u2019s systems your account has not used yet, and what each would open for your builds.')];
  if (typeof PantheonBreadth === 'undefined') { out.push(el('p', { class: 'dim' }, 'The breadth view could not be read.')); return out; }
  if (typeof account === 'undefined' || !account) { out.push(el('p', { class: 'dim' }, 'This view needs your account. Load it in Muninn.')); return out; }
  const v = PantheonBreadth.view(account, lughBreadthJudged());
  out.push(el('div', { class: 'figures section' }, ...['unused', 'started', 'used', 'unknown'].filter(k => k !== 'unknown' || v.counts.unknown).map(k =>
    el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, BREADTH_WORDS[k]), el('div', { class: 'figure-value' }, String(v.counts[k]))))));
  if (v.firsts.length) out.push(el('section', { class: 'section' }, el('h3', {}, 'Worth a look first'),
    el('p', { class: 'dim' }, 'Systems that change builds, that you have not used or only started, open to you or not known yet. The ones touching most of your gear come first.'),
    el('ul', {}, ...v.firsts.slice(0, 6).map(s => el('li', {}, el('b', {}, s.name + ': '), s.builds, s.gate && s.gate.state === 'ask' ? el('span', { class: 'dim' }, ' (' + lughBreadthGate(s) + ')') : null)))));
  else out.push(el('p', {}, 'Every system that changes builds and is open to you is in use.'));
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'System'), el('th', {}, 'Where it counts'), el('th', {}, 'Your account'), el('th', {}, 'For your builds'), el('th', {}, 'Open to you?'), el('th', {}, 'Source')));
  for (const s of v.systems) t.append(el('tr', { class: 'breadth-' + s.state },
    el('td', {}, el('b', {}, s.name), el('div', { class: 'dim' }, BREADTH_WORDS[s.state])), el('td', {}, s.area), el('td', {}, s.have),
    el('td', { class: s.noBuilds ? 'dim' : '' }, s.builds || '-'), el('td', {}, s.state === 'used' ? '-' : lughBreadthGate(s)), el('td', {}, lughBreadthSource(s))));
  out.push(el('section', { class: 'section' }, el('h3', {}, 'Every system'), el('div', { class: 'table-wrap' }, t)));
  const how = el('p', { class: 'dim' }, 'Read from your account: the Warframes with a Helminth ability, shards, arcanes, an Exilus slot or an Umbra slot; weapons with a Catalyst, an Incarnon form or a bonus element; your Rivens, Amps, companions, Archwings and Necramechs; your Focus ways and intrinsics. A system counts as in use once half the gear that can take it does (or, for kinds of gear, a few owned). Whether it is open to you comes from the Guided path\u2019s unlock table. Each line\u2019s wiki link holds the line it is read from.');
  out.push(typeof plainDetails === 'function' ? plainDetails('lugh.breadth', 'How we worked it out', how) : how);
  return out;
}
