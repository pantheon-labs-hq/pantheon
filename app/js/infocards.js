// Info cards: the card that appears while a stat of the upgrade screen is pointed at (or has the keyboard), as in the
// game. A card can have several pages: click a page's pip, or press Tab while pointing at the stat (with the keyboard
// on the stat: the left and right arrow keys, so Tab still moves on).
// PantheonInfo holds what the cards say (worked out from the build's own numbers and the wiki's damage table);
// infoTip() below it is the one card on the page and how it is shown.
'use strict';

(function () {
  // How two primary elements combine (the game's rule; PantheonWeapon.combineElements works the damage out).
  // (normalise, 2026-12-19) From engine/damage.js's table; each pair in the primary elements' own order (Heat first).
  const COMBOS = Object.entries(PantheonDamage.COMBINE).map(([pair, c]) => pair.split('+').sort((a, b) => PantheonDamage.PRIMARY.indexOf(a) - PantheonDamage.PRIMARY.indexOf(b)).concat([c]));
  // What each damage type's status effect does, in Pantheon's own words (numbers: the WARFRAME Wiki's status pages).
  const STATUS = {
    Impact: 'Staggers the enemy. More stacks stagger harder and raise the chance of a Parazon finisher opening.',
    Puncture: 'The enemy deals less damage, and hits on it are more likely to be critical. Stacks add to both.',
    Slash: 'Bleeding: damage over time that ignores armour and shields. Each stack bleeds on its own.',
    Heat: 'Sets the enemy on fire: damage over time, panic, and its armour melts away to half while it burns.',
    Cold: 'Slows the enemy, more with each stack, and raises critical damage against it. At full stacks it freezes.',
    Electricity: 'Chains between nearby enemies, stunning them for a moment and dealing damage over time.',
    Toxin: 'Poison: damage over time that goes straight past shields.',
    Blast: 'After a short delay each stack explodes for a share of the hit. At 10 stacks, or when the enemy dies, they all go off at once on enemies nearby.',
    Radiation: 'Confuses the enemy: it attacks its own side and they attack it. More stacks make it hit its allies harder.',
    Gas: 'A cloud around the enemy that deals damage over time to everything in it. More stacks widen the cloud.',
    Magnetic: 'Much more damage to shields and Overguard, and the enemy\'s shields stop recharging. Breaking its shields zaps enemies nearby.',
    Viral: 'The enemy takes more damage to its health, more with each stack up to ten.',
    Corrosive: 'Strips a share of the enemy\'s armour, more with each stack up to ten.',
    Void: 'Pulls bullets towards the spot that was hit for a few seconds.',
    Tau: 'The enemy is more likely to be given every other status effect.'
  };
  const PRIMARY = PantheonDamage.PRIMARY;   // (normalise, 2026-12-19) engine/damage.js

  // The factions a damage type is strong and weak against, from the wiki's damage table (wiki.damage):
  // [{ faction, multiplier }], strong ones first.
  function efficacy(damage, type) {
    const WIKI = { Electricity: 'Electricity' };
    const t = damage && damage.Types && (damage.Types[WIKI[type] || type] || damage.Types[type]);
    if (!t) return [];
    // (The table also lists the players' own shields and health, which no weapon of yours is aimed at.)
    const foe = f => !/^Tenno /.test(f);
    return (t.Positives || []).filter(foe).map(f => ({ faction: f, multiplier: 1.5 })).concat((t.Negatives || []).filter(foe).map(f => ({ faction: f, multiplier: 0.5 })));
  }
  // The combinations a type takes part in: a primary element's three, or the pair a combined one is made from.
  function combinations(type) {
    return PRIMARY.includes(type) ? COMBOS.filter(c => c[0] === type || c[1] === type) : COMBOS.filter(c => c[2] === type);
  }
  // A status chance spread over the damage types a hit carries: [{ type, chance (percent) }], largest first.
  function statusByType(statusChance, weights) {
    return Object.entries(weights || {}).filter(([, w]) => w > 0).map(([type, w]) => ({ type, chance: (Number(statusChance) || 0) * w * 100 })).sort((a, b) => b.chance - a.chance);
  }
  // A critical chance as the game's tiers: [{ tier ('no critical', 'yellow', 'orange', 'red'), share (0-1), multiplier }].
  // enhance: the Vigilante set's chance (0.05 a piece) that a critical hit is one tier higher (a hit that is not
  // critical is never raised).
  function critTiers(chance, multiplier, enhance) {
    const c = Math.max(0, Number(chance) || 0), m = Number(multiplier) || 1, low = Math.floor(c), part = c - low, e = Math.max(0, Math.min(1, Number(enhance) || 0));
    const NAME = ['no critical', 'yellow', 'orange', 'red'];
    const share = {};
    const put = (k, v) => { if (v > 1e-9) share[k] = (share[k] || 0) + v; };
    for (const [k, v] of [[low, 1 - part], [low + 1, part]]) {
      if (k >= 1 && e > 0) { put(k, v * (1 - e)); put(k + 1, v * e); } else put(k, v);
    }
    return Object.keys(share).map(Number).sort((x, y) => x - y).map(k => ({ tier: NAME[Math.min(k, 3)] + (k > 3 ? ' (tier ' + k + ')' : ''), share: share[k], multiplier: k ? 1 + k * (m - 1) : 1 }));
  }
  // What the wiki's page says an Incarnon evolution does, every line of it, with the weapon's own value in place of
  // the page's X. table: wiki.incarnonIcons (text, variants); page: the Incarnon page; weapon: its name. [] when the
  // table has nothing for it.
  function evolutionLines(table, page, weapon, name) {
    const t = table && table.text && table.text[page] ? table.text[page][name] : null;
    if (!t || !Array.isArray(t.d)) return [];
    const variants = (table.variants && table.variants[page]) || [], norm = x => PantheonCodex.nameKey(x);
    const at = variants.findIndex(v => norm(v) === norm(weapon)), values = Array.isArray(t.v) ? t.v : [];
    const mine = values.length === 1 ? values[0] : at >= 0 && values.length === variants.length ? values[at] : null;
    const set = {};
    if (mine) for (const m of String(mine).matchAll(/([A-Z])\s*=\s*([0-9.]+\s*[%x]?)/g)) set[m[1]] = m[2].trim();
    const lines = t.d.map(line => line.replace(/([+\-]?)\b([A-Z])\b(%?)/g, (all, sign, letter, pct) => (set[letter] == null ? all : sign + (pct ? set[letter].replace(/%$/, '') : set[letter]) + pct)));
    // A page whose values could not be told apart by weapon lists them all.
    if (!mine && values.length) lines.push(values.map((v, i) => (variants[i] ? variants[i] + ': ' : '') + v).join('; '));
    return lines;
  }
  // An augment's line with its numbers scaled by the build's ability stats: a percentage by Strength, seconds by
  // Duration, metres by Range (the rule most augments follow; the game's own card shows the scaled numbers the same
  // way, e.g. Mind Freak's 1,000% -> 2,139% at 214% Strength). Returns [{ text } or { base, value, unit, by }].
  function scaleAugment(line, stats) {
    const st = stats || {}, out = [], re = /(\d[\d,]*(?:\.\d+)?)\s?(%|s\b|m\b)/g, text = String(line || '');
    let last = 0, m;
    while ((m = re.exec(text))) {
      const base = Number(m[1].replace(/,/g, '')), unit = m[2], by = unit === '%' ? 'strength' : unit === 's' ? 'duration' : 'range', k = Number(st[by]);
      if (!Number.isFinite(base) || !Number.isFinite(k) || k <= 0) continue;
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      out.push({ base, value: base * k, unit, by });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
  }
  // The energy an ability costs at an Efficiency (1 = 100%): the game keeps the cost between 25% and 175%.
  // (s54) The words on a weapon's first damage cards. A melee weapon has hits, with no shots, projectiles or
  // reloads (its cards read "Damage per shot, 1 projectiles a shot", "while firing", "With reloads: no magazine").
  // -> { hit: [title, note], second: note, reloads: whether a reload card belongs }.
  function hitWords(melee, multishot) {
    if (melee) return { hit: ['Damage per hit', 'before critical hits'], second: 'while attacking, critical hits averaged in', reloads: false };
    const shown = String(Math.round((Number(multishot) || 1) * 100) / 100);
    return { hit: ['Damage per shot', 'before critical hits · ' + shown + (shown === '1' ? ' projectile a shot' : ' projectiles a shot')], second: 'while firing, critical hits averaged in', reloads: true };
  }
  // (s54) A number rounded as the game's Arsenal rounds it: a number that stands exactly halfway between two digits
  // goes to the even one. Read in the game, 2026-11-29: a 1.25 s reload shows as 1.2 s and a 16.25x multiplier as
  // 16.2x. Only a number that is exactly a half counts (one a computer holds exactly: 1.25, 16.25, 0.375); any other
  // is rounded the usual way, as the game's own arithmetic then decides and Pantheon cannot follow it digit for digit.
  function gameRound(value, digits) {
    const v = Number(value), p = Math.pow(10, Math.max(0, Math.floor(Number(digits) || 0)));
    if (!Number.isFinite(v)) return v;
    const s = Math.abs(v) * p, low = Math.floor(s), tie = s - low === 0.5 && Math.fround(v) === v;
    const out = tie ? (low % 2 === 0 ? low : low + 1) / p : Number(Math.abs(v).toFixed(Math.max(0, Math.floor(Number(digits) || 0))));
    return v < 0 ? -out : out;
  }
  function costShare(efficiency) { return Math.min(1.75, Math.max(0.25, 2 - (Number(efficiency) || 0))); }
  // What a Warframe gains by rank 30, as the game's Rank Bonuses card lists it: ['+50 Base Energy', ...].
  function rankBonuses(gains) {
    const g = gains || {}, LABEL = [['energy', 'Energy'], ['health', 'Health'], ['shield', 'Shield'], ['armor', 'Armor']];
    return LABEL.filter(([k]) => Number(g[k]) > 0).map(([k, name]) => '+' + g[k] + ' Base ' + name);
  }
  // DE's text without its colour marks and placeholders that have no number here.
  function plain(text) { return String(text == null ? '' : text).replace(/<[^>]+>/g, '').replace(/\|[A-Z_]+\|%?/g, '').replace(/\s+/g, ' ').trim(); }
  // One ability number for its card: { label, base, value, unit, changed (the build moved it), better (true, false or
  // null when neither) }. An energy cost that rises is worse; everything else that rises is taken as better.
  // A number that starts low and grows to a high end (Light's Sanctuary's healing and radius, which grow while the
  // well stands) also has baseMax and valueMax: the card shows both ends, "5 - 10 m".
  function abilityRow(row) {
    const LABEL = { energy: 'Energy cost', range: 'Range', duration: 'Duration', strength: 'Strength', misc: '' };
    const base = row.base, value = row.value;
    const label = row.label ? row.label.charAt(0).toUpperCase() + row.label.slice(1) : (LABEL[row.field] || row.field || '');
    const moved = (a, b) => a != null && b != null && Math.abs(b - a) > 1e-6 * Math.max(1, Math.abs(a));
    const two = row.baseMax != null && Number.isFinite(row.baseMax) && moved(base, row.baseMax);
    const baseMax = two ? row.baseMax : null, valueMax = two ? (row.valueMax != null ? row.valueMax : row.baseMax) : null;
    const changed = moved(base, value) || (two && moved(baseMax, valueMax));
    return { label, base, value, baseMax, valueMax, unit: row.unit || '', changed, better: !changed ? null : row.field === 'energy' ? value < base : (two ? valueMax > baseMax || value > base : value > base) };
  }

  // Effective health step by step, from the survival engine's answer (PantheonSurvival.evaluate): [{ key, label,
  // value, note }]: health alone; behind its armour; with the shields; with the damage reduction of abilities (while
  // they are up); with Overguard; and with Adaptation at its full resistance. adaptation: adaptationOf()'s answer.
  function ehpLayers(sv, adaptation) {
    const r = sv || {}, e = r.effective || {}, out = [];
    const health = Number(r.health) || 0, withArmor = Number(e.health) || health, shields = Number(e.shields) || 0;
    out.push({ key: 'health', label: 'Health alone', value: health });
    out.push({ key: 'armor', label: 'With armour', value: withArmor, note: Math.round((Number(r.armorReduction) || 0) * 100) + '% less damage to health' });
    out.push({ key: 'shields', label: 'With shields', value: withArmor + shields, note: shields ? 'shields halve what hits them' : 'no shields' });
    const net = Number(r.netReduction) || 0, guarded = Number.isFinite(e.guarded) ? e.guarded : withArmor + shields;
    out.push({ key: 'reduction', label: 'With ability damage reduction', value: guarded, note: net > 0.0005 ? Math.round(net * 100) + '% less damage while the abilities are up' : 'none on this build' });
    let all = guarded;
    if (Number(e.overguard) > 0) { all = guarded + e.overguard; out.push({ key: 'overguard', label: 'With Overguard', value: all, note: 'Overguard is not helped by armour or reduction' }); }
    if (adaptation) {
      const k = 1 / (1 - Math.min(0.99, adaptation.cap));
      out.push({ key: 'adaptation', label: 'With Adaptation at full', value: guarded * k + (all - guarded), note: Math.round(adaptation.cap * 100) + '% less of one damage type after ' + adaptation.hits + ' hits of it' });
    }
    return out;
  }
  // Adaptation as fitted: { perStack (0.1), cap (0.9), seconds (20), hits (hits of one damage type to reach the cap) },
  // read from DE's text at the mod's rank; null when the build has none. list: [{ mod, rank }].
  function adaptationOf(list) {
    const x = (list || []).find(m => m && m.mod && m.mod.name === 'Adaptation');
    if (!x) return null;
    const levels = x.mod.levelStats || [], at = levels[Math.max(0, Math.min(levels.length - 1, Math.round(Number(x.rank) || 0)))];
    const text = ((at && at.stats) || []).join(' ').replace(/<[^>]+>/g, '');
    const m = /([0-9.]+)% Resistance to that Damage Type for ([0-9.]+)s[^0-9]*Stacks up to ([0-9.]+)%/.exec(text);
    const perStack = m ? Number(m[1]) / 100 : 0.1, cap = m ? Number(m[3]) / 100 : 0.9, seconds = m ? Number(m[2]) : 20;
    return { perStack, cap, seconds, hits: perStack > 0 ? Math.ceil(cap / perStack - 1e-9) : 0 };
  }
  // Health a second this build gets without doing anything for it, from the sustain sweep's entries and the frame
  // stats' own (shards, invigorations): [{ name, perSecond, condition }]. o: { entries, frame, names (the build's mods,
  // aura and arcanes by name), base (health a second from shards and invigorations) }. `most`: what it grows to
  // over a mission when it does (Citrine's passive: 5 a second, 25 after 200 Health Orbs); `always`: it runs without
  // anything being done (an ability's healing only while the ability is up).
  function regenSources(o) {
    const out = [], names = new Set(o.names || []);
    if (Number(o.base) > 0) out.push({ name: 'Archon shards and invigoration', perSecond: Number(o.base), most: null, always: true, condition: '' });
    for (const e of o.entries || []) {
      const g = (e.gives || []).find(x => x.resource === 'health' && x.unit === 'per-second');
      if (!g || e.kind === 'shard' || e.kind === 'invigoration') continue;
      const mine = (e.kind === 'passive' || e.kind === 'ability') ? e.frame === o.frame : names.has(e.name);
      if (!mine) continue;
      const per = Number(g.amount) || 0, most = Number(g.upTo) > per ? Number(g.upTo) : null;
      out.push({ name: e.kind === 'passive' ? e.frame + ' (passive)' : e.name, perSecond: per, most, always: e.kind !== 'ability', condition: e.condition || (e.kind === 'ability' ? 'while the ability is up' : '') });
    }
    return out;
  }
  // What the always-on regeneration adds up to: { start (as a mission begins), most (once everything that grows has
  // grown; the same as start when nothing grows) }.
  function regenTotal(list) {
    const on = (list || []).filter(x => x.always);
    return { start: on.reduce((t, x) => t + x.perSecond, 0), most: on.reduce((t, x) => t + (x.most || x.perSecond), 0) };
  }
  // A number as the game's cards write it: cut to one decimal, not rounded (a 0.25 s delay shows as 0.2).
  function cut1(v) { return Math.floor((Number(v) || 0) * 10 + 1e-9) / 10; }

  // (2026-12-19, walkthrough) Rows of an ability card that share a name: the wiki's table gives some abilities two
  // numbers in the same words (Brysko's Deadman's Hand: "Electricity Hit Damage" 500-800 and 1,000-1,750). Such rows
  // are told apart by their place, "(1 of 2)", "(2 of 2)", within each part of the ability (tabs: each row's part, or
  // null); only rows that are shown (a name and a number) count. The rows are copied, not changed.
  function labelsApart(list, tabs) {
    const rows = (Array.isArray(list) ? list : []).map(r => Object.assign({}, r));
    const keyOf = (r, i) => (r && r.label && r.base != null ? String(r.label).toLowerCase() + '\u0000' + String((tabs && tabs[i]) || '') : null);
    const total = new Map(), seen = new Map();
    rows.forEach((r, i) => { const k = keyOf(r, i); if (k) total.set(k, (total.get(k) || 0) + 1); });
    rows.forEach((r, i) => { const k = keyOf(r, i), n = k ? total.get(k) : 0; if (n > 1) { const at = (seen.get(k) || 0) + 1; seen.set(k, at); r.label = r.label + ' (' + at + ' of ' + n + ')'; } });
    return rows;
  }
  const api = { COMBOS, STATUS, PRIMARY, evolutionLines, scaleAugment, ehpLayers, adaptationOf, regenSources, regenTotal, cut1, efficacy, combinations, statusByType, critTiers, costShare, gameRound, hitWords, rankBonuses, plain, abilityRow, labelsApart };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonInfo = api;
})();

// ---- The card ---------------------------------------------------------------------------------------------------------

// The one info card of the page. show(anchor, make, how): make() gives { title, icon (a node), sub (a line under the
// title), pages: [[nodes]] }; how is 'hover' or 'focus'.
const infoCard = (() => {
  let box = null, anchor = null, pages = [], page = 0, how = '', timer = null, head = null, body = null, watch = null;
  const hide = () => { clearTimeout(timer); timer = null; clearInterval(watch); watch = null; if (box) box.hidden = true; anchor = null; };
  // (2026-12-19, walkthrough B2) Is the stat still on the page and shown? A card shown by the keyboard's or a click's
  // focus left only on blur, which a stat drawn away (a Warframe picked, a tab changed) or hidden never sends: Khora's
  // "Total damage" card stayed over the Weapon tab. While a card is open it looks four times a second.
  const anchorShown = n => {
    if (!n || !n.isConnected) return false;
    try { if (typeof n.checkVisibility === 'function') return n.checkVisibility({ visibilityProperty: true }); } catch (e) { /* the rectangles below */ }
    return !!(n.getClientRects && n.getClientRects().length);
  };
  const check = () => { if (anchor && !anchorShown(anchor)) hide(); return !!(anchor && box && !box.hidden); };
  const place = () => {
    if (!anchor || !box) return;
    const r = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let left = r.right + 8;
    if (left + w > vw - 6) left = Math.max(6, r.left - w - 8);
    const top = Math.max(6, Math.min(r.top, vh - h - 6));
    box.style.left = Math.round(left) + 'px';
    box.style.top = Math.round(top) + 'px';
  };
  const draw = info => {
    const pips = pages.length > 1 ? el('span', { class: 'info-pips', role: 'tablist', 'aria-label': 'Pages' },
      ...pages.map((_, i) => el('button', { class: 'info-pip' + (i === page ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(i === page), 'aria-label': 'Page ' + (i + 1) + ' of ' + pages.length, onclick: () => turn(i) })),
      el('kbd', { class: 'info-key', 'aria-label': 'Press Tab to turn the page' }, 'Tab')) : null;
    // (replaceChildren would write the word "null" for a part that is not there.)
    head.replaceChildren(...[el('span', { class: 'info-title' }, info.icon || null, el('span', {}, info.title || '')), pips].filter(Boolean));
    body.replaceChildren(...[info.sub ? el('div', { class: 'info-sub' }, info.sub) : null].concat(pages[page] || []).filter(Boolean));
    box.dataset.pages = String(pages.length);
  };
  let last = null;
  const turn = i => { if (!pages.length) return; page = ((i % pages.length) + pages.length) % pages.length; draw(last); place(); };
  const ensure = () => {
    if (box) return;
    head = el('div', { class: 'info-head' }); body = el('div', { class: 'info-body' });
    box = el('div', { class: 'info-card', role: 'tooltip', id: 'infoCard' }, head, body);
    box.hidden = true;
    document.body.append(box);
    // The card stays while the pointer is on the stat or on the card; a stat that was drawn away takes it along.
    document.addEventListener('mousemove', e => {
      if (!anchor || how !== 'hover') return;
      const on = anchor.isConnected && (anchor.contains(e.target) || box.contains(e.target));
      if (on) { clearTimeout(timer); timer = null; } else if (!timer) timer = setTimeout(hide, anchor.isConnected ? 180 : 0);
    });
    // Tab turns the page while a stat is pointed at (as in the game); with the keyboard on a stat, the arrow keys do.
    document.addEventListener('keydown', e => {
      if (!anchor || box.hidden) return;
      if (e.key === 'Escape') { hide(); return; }
      if (pages.length < 2) return;
      if (e.key === 'Tab' && how === 'hover' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); turn(page + (e.shiftKey ? -1 : 1)); }
      else if (how === 'focus' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); turn(page + (e.key === 'ArrowRight' ? 1 : -1)); }
    }, true);
    // (2026-12-19, walkthrough B2) A scroll that moves the stat (the page, or a box that holds it) puts the card away, as
    // the game's does; a scroll of anything else (the card's own text, another list) leaves it.
    window.addEventListener('scroll', e => {
      if (!anchor) return;
      const t = e.target;
      if (box && t && t.nodeType === 1 && box.contains(t)) return;
      if (t === document || t === window || t === document.documentElement || t === document.body || (t && t.nodeType === 1 && t.contains(anchor))) hide();
    }, true);
    window.addEventListener('hashchange', hide);
    window.addEventListener('popstate', hide);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  };
  return {
    show(node, make, by) {
      ensure();
      let info = null;
      try { info = make(); } catch (e) { info = null; }
      if (!info || !Array.isArray(info.pages) || !info.pages.length) { hide(); return; }
      clearTimeout(timer); timer = null;
      const same = anchor === node;
      anchor = node; how = by; pages = info.pages; last = info;
      if (!same) page = 0;
      page = Math.min(page, pages.length - 1);
      draw(info);
      // (2026-12-19, display audit) Inside a modal dialog (the slot picker) the card joins the dialog: on the page it was
      // under the dialog's top layer, so it was never seen.
      const layer = pantheonLayerOf(node);
      if (box.parentNode !== layer) layer.append(box);
      box.hidden = false;
      place();
      if (!watch) watch = setInterval(check, 250);
    },
    // check(): the look made while a card is open, now (tests call it): closes a card whose stat is gone; true while open.
    hide, turn, check, isOpen() { return !!(box && !box.hidden); }, page() { return page; }, anchor() { return anchor; }
  };
})();

// Gives a node its info card: shown while it is pointed at or has the keyboard. make() is called each time, so the
// card says what the build says now. Returns the node.
function infoTip(node, make) {
  node.classList.add('has-info');
  if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '0');
  node.setAttribute('aria-describedby', 'infoCard');
  node.addEventListener('mouseenter', () => infoCard.show(node, make, 'hover'));
  node.addEventListener('focus', () => infoCard.show(node, make, 'focus'));
  node.addEventListener('blur', () => { if (infoCard.anchor() === node) infoCard.hide(); });
  return node;
}

// ---- What the cards hold ------------------------------------------------------------------------------------------------

// (A child may be a list of nodes: el() takes them one by one.)
const infoP = (...kids) => el('p', {}, ...kids.flat(Infinity));
const infoHead = text => el('div', { class: 'info-section' }, text);
const infoPoint = (...kids) => el('div', { class: 'info-point' }, el('span', { class: 'info-dot', 'aria-hidden': 'true' }, '◆'), el('span', {}, ...kids.flat(Infinity)));
const infoNum = (v, digits) => el('b', {}, typeof v === 'number' ? v.toLocaleString(PantheonFormat.locale(), { maximumFractionDigits: digits == null ? 1 : digits }) : String(v));
// "🔥 Heat": a damage type with its icon.
const infoType = type => el('span', { class: 'info-type dmg-c-' + type }, damageIcon(type), ' ' + type);

// (s54) What a damage type's status does when the older table has no line for it: Tau and its combinations
// (PantheonDamage.STATUS_WORDS), and a type the game added after this version of Pantheon ("Unknown damage N").
function damageTypeWords(type) {
  const DT = typeof PantheonDamage !== 'undefined' ? PantheonDamage : null;
  if (!DT) return '';
  if (DT.isUnknown(type)) return 'The game added this damage type after this version of Pantheon. It is counted in the hit. Its name, weaknesses and status effect are not known here yet.';
  const w = DT.STATUS_WORDS[type];
  return w ? w.text + (w.estimate ? ' (Estimate. ' + (w.missing || 'Not in the Tau update\'s notes.') + ')' : '') : '';
}

// A damage type's card: who it is strong and weak against and what its status effect does; then how it combines.
// o (optional): { value, full (this build's damage of the type, arsenal and all on), sources() (what adds to it) }.
function damageTypeInfo(type, o) {
  const I = PantheonInfo, eff = I.efficacy(typeof wiki !== 'undefined' && wiki ? wiki.damage : null, type), combos = I.combinations(type);
  const first = [infoHead('Damage efficacy'),
    ...(eff.length ? eff.map(e => el('div', { class: 'info-line' }, el('b', { class: e.multiplier > 1 ? 'info-good' : 'info-bad' }, 'x' + e.multiplier), ' damage to ', el('span', { class: 'info-name' }, e.faction)))
      : [el('div', { class: 'info-line dim' }, 'The same damage to every faction.')]),
    infoHead('Status effect'), infoP(damageIcon(type), ' ', I.STATUS[type] || damageTypeWords(type) || 'No status effect of its own.')];
  // (s54) Tau's combinations: made by a Tau mod with a physical mod, as announced for the Tau update.
  const DT = typeof PantheonDamage !== 'undefined' ? PantheonDamage : null;
  const tauFrom = DT ? Object.keys(DT.TAU_COMBINE).find(p => DT.TAU_COMBINE[p] === type) : null;
  if (tauFrom) first.push(infoHead('How it is made'), infoP('A Tau mod and ' + (tauFrom === 'Impact' ? 'an' : 'a') + ' ' + tauFrom + ' mod on the same weapon. The weapon\'s own ' + tauFrom + ' damage does not count, and a weapon with no physical damage of its own (the Haalvu, a Grimoire) makes none.'),
    el('div', { class: 'info-line dim' }, 'From the Tau update\'s notes.'));
  const made = !I.PRIMARY.includes(type) && combos.length;
  const second = combos.length ? [infoP(made ? 'Made by fitting both of these elements; the two mods that sit closest to the first slot combine first.' : 'Two different primary elements on a weapon combine into a new damage type, in slot order.'),
    infoHead('Combinations'), ...combos.map(c => el('div', { class: 'info-line' }, infoType(c[0]), ' + ', infoType(c[1]), ' = ', infoType(c[2])))] : null;
  if (o && o.value != null) {
    first.unshift(infoPoint('This build: ', ...infoBoth(o.value, o.full, infoFix(1)), ' ', type, ' damage a hit.'));
    let src = [];
    if (typeof o.sources === 'function') { try { src = infoSources(o.sources(), infoSigned(1, ''), true); } catch (e) { src = []; } }
    first.push(...src);
  }
  return infoStale({ title: type.toUpperCase(), icon: damageIcon(type), pages: second ? [first, second] : [first] }, typeof updateStatusWarning === 'function' ? updateStatusWarning() : '');
}

// A number of a card with its other end: the arsenal value, and "(all on: N)" in green when every conditional of
// the config moves it. v, f: the two values (f null or the same: only the first is written); text: v => string.
function infoBoth(v, f, text) {
  const t = text || (x => x.toLocaleString(PantheonFormat.locale(), { maximumFractionDigits: 1 }));
  const a = t(v), b = f == null ? a : t(f);
  return a === b ? [el('b', {}, a)] : [el('b', {}, a), el('span', { class: 'info-on' }, ' (all on: ', el('b', { class: 'info-good' }, b), ')')];
}
const infoFix = d => x => (Number(x) || 0).toLocaleString(PantheonFormat.locale(), { maximumFractionDigits: d });
// The line that says what the two numbers of a card are.
const infoLegend = () => el('div', { class: 'info-line dim info-legend' }, 'First number: the arsenal\'s (nothing triggered). "All on": every conditional of this config turned on.');

// "What adds to it": the things on the build that move a number, each with what it adds to the arsenal value and
// to the all-on one. list: [{ name, arsenal, full, note }] (null: it does not act there); text: v => string (signed).
// only: 'the lines need not add up' is said for a weapon's numbers, where things multiply each other.
function infoSources(list, text, multiply) {
  const rows = (list || []).filter(Boolean);
  if (!rows.length) return [infoHead('What adds to it'), el('div', { class: 'info-line dim' }, 'Nothing fitted to this build changes it.')];
  const cell = v => (v == null || Math.abs(v) < 1e-9 ? '\u2014' : text(v));
  return [infoHead('What adds to it'),
    el('div', { class: 'info-stat info-src-head' }, el('span', {}, ''), el('span', { class: 'info-src-cols' }, el('span', {}, 'Arsenal'), el('span', {}, 'All on'))),
    ...rows.map(x => el('div', { class: 'info-stat info-src' }, el('span', { class: 'info-stat-name' }, x.name + (x.note ? ' (' + x.note + ')' : '')),
      el('span', { class: 'info-src-cols' }, el('b', {}, cell(x.arsenal)), el('b', { class: x.full != null && x.arsenal != null && Math.abs(x.full - x.arsenal) < 1e-9 ? '' : 'info-good' }, cell(x.full))))),
    multiply ? el('div', { class: 'info-line dim' }, 'Each line is how much lower the number would be without that one thing. They multiply each other, so they need not add up.') : null].filter(Boolean);
}
const infoSigned = (digits, unit) => v => (v > 0 ? '+' : '') + (Number(v) || 0).toLocaleString(PantheonFormat.locale(), { maximumFractionDigits: digits }) + (unit || '');

// (2026-12-26) The card of the line under Status chance: what Tau on the enemy makes of it. t: PantheonStatus.tauRow's.
function tauStatusInfo(t) {
  return { title: 'TAU ON THE ENEMY', pages: [[infoP('Each Tau status on an enemy raises the status chance of the hits after it by 10%, at most 10 stacks: +100%, twice the chance. It multiplies the chance your mods already made.'),
    infoPoint('Here: ', ...infoBoth(t.value, t.full, x => infoFix(1)(x) + '%'), ' with ' + t.stacks + PantheonFormat.word(t.stacks, ' stack', ' stacks') + '.'),
    infoPoint('A stack lasts 8 s. Statuses an attack always applies gain nothing.'),
    el('div', { class: 'info-line dim' }, 'From the WARFRAME Wiki, read 2026-12-26. The game\'s own Arsenal doesn\'t show this line.')]] };
}

// A weapon stat's card. key: a row of the stats table; row: { label, value, full }; ctx: { attack (the attack's
// numbers from PantheonAttacks.arsenalModes: status chance and weights, critical numbers, fire rate, magazine; its
// `full` holds the same with every conditional on), melee }.
function weaponStatInfo(key, row, ctx) {
  const I = PantheonInfo, a = ctx.attack || {}, on = a.full || null, v = row.value, f = row.full == null ? v : row.full;
  const moved = on && Math.abs(f - v) > 5e-4 * Math.max(1, Math.abs(v));
  // ctx.sources(): what each fitted thing adds to this number (PantheonAttacks.contributions and the page's own).
  let src = [];
  if (typeof ctx.sources === 'function') { try { src = infoSources(ctx.sources(), infoSigned(row.unit === 'x' ? 2 : 1, row.unit === '%' ? '%' : row.unit === 's' ? ' s' : ''), true); } catch (e) { src = []; } }
  const card = (title, ...nodes) => ({ title: title.toUpperCase(), pages: [nodes.flat(Infinity).filter(Boolean).concat(moved ? [infoLegend()] : [], src)] });
  switch (key) {
    case 'statusChance': {
      const per = I.statusByType(a.statusChance, a.statusWeights), perOn = on ? I.statusByType(on.statusChance, on.statusWeights) : [];
      const types = per.map(p => p.type).concat(perOn.map(p => p.type).filter(t => !per.some(p => p.type === t)));
      const of = (list, t) => (list.find(p => p.type === t) || { chance: 0 }).chance;
      return card('Status', infoP('The chance that a hit applies a status effect, picked by the damage types the hit carries.'),
        infoP('Above 100%, a hit can apply more than one status effect at once.'),
        types.length ? infoPoint('Chance for each status effect, per hit:') : null,
        ...types.map(t => el('div', { class: 'info-line' }, infoType(t), ': ', ...infoBoth(of(per, t), on ? of(perOn, t) : null, x => infoFix(1)(x) + '%'))));
    }
    case 'critChance': {
      const vig = Number(a.vigilante) || 0, vigOn = on ? Number(on.vigilante) || 0 : vig;
      const tiers = I.critTiers((Number(v) || 0) / 100, a.critMultiplier, vig), tiersOn = moved ? I.critTiers((Number(f) || 0) / 100, on.critMultiplier, vigOn) : [];
      const tierLine = t => infoPoint(infoNum(t.share * 100), '% of hits: ', t.tier, t.multiplier > 1 ? [' (x', infoNum(t.multiplier, 2), ')'] : '');
      return card('Critical chance', infoP('The chance that a hit is a critical hit. Above 100% every hit is critical, and what is over is the chance of a stronger one.'),
        moved ? infoHead('Arsenal: ' + infoFix(1)(v) + '%') : null, ...tiers.map(tierLine),
        a.avgCrit ? infoPoint('An average hit deals x', ...infoBoth(a.avgCrit, on && on.avgCrit, infoFix(2)), ' its damage.') : null,
        moved ? infoHead('All on: ' + infoFix(1)(f) + '%') : null, ...tiersOn.map(tierLine),
        vig || vigOn ? el('div', { class: 'info-line dim' }, 'Vigilante set: ' + infoFix(0)((vig || vigOn) * 100) + '% of critical hits are one tier higher (5% for each piece of the set you wear). It is in the tiers and the average hit above; the game\'s own screen does not show it.') : null);
    }
    case 'critMultiplier':
      return card('Critical multiplier', infoP('How many times its damage a critical hit deals. Each tier above yellow adds the multiplier, less one, again.'),
        infoPoint('Yellow x', ...infoBoth(v, f, infoFix(2)), ', orange x', ...infoBoth(1 + 2 * (v - 1), 1 + 2 * (f - 1), infoFix(2)), ', red x', ...infoBoth(1 + 3 * (v - 1), 1 + 3 * (f - 1), infoFix(2)), '.'),
        infoPoint('A headshot doubles a critical hit\'s multiplier on top of the headshot bonus.'));
    case 'fireRate':
      return card(row.label, infoP(ctx.melee ? 'How fast the weapon swings: a multiplier on its animations.' : 'Shots a second while the trigger is held.'),
        !ctx.melee && v > 0 ? infoPoint('One shot every ', ...infoBoth(1 / v, f > 0 ? 1 / f : null, infoFix(2)), ' s.') : null,
        !ctx.melee && v > 0 && a.magazine ? infoPoint('A full magazine lasts ', ...infoBoth(a.magazine / v, on && on.magazine && f > 0 ? on.magazine / f : null, infoFix(1)), ' s.') : null);
    case 'multishot': {
      const say = x => { const whole = Math.floor(x), part = x - whole; return infoFix(0)(whole) + (part > 0.001 ? ', and ' + infoFix(0)(part * 100) + '% of shots fire one more' : ''); };
      return card('Multishot', infoP('How many projectiles a shot fires on average, for one round of ammunition. Each projectile rolls its own critical hit and status effect.'),
        infoPoint('Every shot fires ', ...infoBoth(v, f, say), '.'));
    }
    case 'magazine':
      return card('Magazine', infoP('Rounds before the weapon reloads.'), a.fireRate > 0 ? infoPoint('Empty in ', ...infoBoth(v / a.fireRate, on && on.fireRate > 0 ? f / on.fireRate : null, infoFix(1)), ' s of firing.') : null);
    case 'reload': {
      const share = (mag, rate, re) => (rate > 0 && mag ? mag / rate / (mag / rate + re) * 100 : null);
      const s0 = share(a.magazine, a.fireRate, v), s1 = on ? share(on.magazine, on.fireRate, f) : null;
      return card('Reload', infoP('Seconds to reload an empty magazine.'), s0 != null ? infoPoint('Firing ', ...infoBoth(s0, s1, infoFix(0)), '% of the time when you never stop.') : null);
    }
    case 'punchThrough':
      return card('Punch through', infoP('Metres of body or cover a shot passes through and still hits what is behind.'), moved ? infoPoint(...infoBoth(v, f, infoFix(1)), ' m.') : null);
    case 'damage':
      return card('Total damage', infoP('Every damage type of one hit added up', ctx.melee ? '.' : ', times multishot.'),
        infoPoint(...infoBoth(v, f, infoFix(1)), ' before critical hits, weak points and the enemy\'s weaknesses and armour.'),
        ctx.evolutionBase ? infoPoint('The game\'s screen counts the base damage an Incarnon evolution adds (+', infoNum(ctx.evolutionBase, 0), ' here) twice in this total. Pantheon shows the screen\'s number so you can check it against the game; a hit deals the rows above added up.') : null);
    default: return null;
  }
}

// A Warframe stat's card. ctx: { stats (health, shield, armor, energy, sprint), ability (strength, duration, range,
// efficiency as multipliers), survival (the planner's survival detail), frame, adaptation, regen, on: { stats,
// ability, survival } (the same with every conditional source of the build counted; null when there is none) }.
function frameStatInfo(key, ctx) {
  const I = PantheonInfo, s = ctx.stats || {}, a = ctx.ability || {}, S = typeof PantheonSurvival !== 'undefined' ? PantheonSurvival : null;
  const on = ctx.on || null, s1 = (on && on.stats) || null, a1 = (on && on.ability) || null, sv1 = (on && on.survival) || null;
  const differs = (x, y) => y != null && Math.abs(Number(y) - Number(x)) > 5e-4 * Math.max(1, Math.abs(Number(x)));
  let legend = false;
  const two = (x, y, text) => { if (differs(x, y)) legend = true; return infoBoth(x, differs(x, y) ? y : null, text); };
  // What adds to this stat: the build's sources of it as the stat engines list them (ctx.sources: { frame, frameOn,
  // ability, abilityOn (the sources lists; the "On" ones with every conditional counted), base (rank-30 stats) }).
  const srcOf = () => {
    const S0 = ctx.sources;
    if (!S0) return [];
    const isAbility = ['strength', 'duration', 'range', 'efficiency', 'castSpeed'].includes(key), k = key;
    if (!isAbility && !['health', 'shield', 'armor', 'energy', 'sprint'].includes(k)) return [];
    const a0 = (isAbility ? S0.ability : S0.frame) || [], a1 = (isAbility ? S0.abilityOn : S0.frameOn) || a0;
    const say = x => (x.how === 'flat' ? infoSigned(0, '')(x.value) : x.how === 'times' ? 'x' + infoFix(2)(x.value) : infoSigned(1, '%')(x.value * 100));
    const rows = a1.filter(x => x.stat === k && x.value != null).map(x => { const base = a0.find(y => y.id === x.id); return { name: x.name, arsenal: base && base.counted ? say(x) : null, full: x.counted ? say(x) : null, note: x.conditional ? 'conditional' : '' }; });
    const head = isAbility ? 'Starts at 100%.' : S0.base && S0.base[k] != null ? 'At rank 30 without mods: ' + infoFix(k === 'sprint' ? 2 : 0)(S0.base[k]) + '.' : '';
    const cell = v => (v == null ? '\u2014' : v);
    return [infoHead('What adds to it'), head ? el('div', { class: 'info-line dim' }, head) : null,
      ...(rows.length ? [el('div', { class: 'info-stat info-src-head' }, el('span', {}, ''), el('span', { class: 'info-src-cols' }, el('span', {}, 'Arsenal'), el('span', {}, 'All on'))),
        ...rows.map(x => el('div', { class: 'info-stat info-src' }, el('span', { class: 'info-stat-name' }, x.name + (x.note ? ' (' + x.note + ')' : '')),
          el('span', { class: 'info-src-cols' }, el('b', {}, cell(x.arsenal)), el('b', { class: x.arsenal === x.full ? '' : 'info-good' }, cell(x.full)))))]
        : [el('div', { class: 'info-line dim' }, 'Nothing fitted to this build changes it.')]),
      rows.some(x => /%/.test(String(x.full || x.arsenal))) && !isAbility ? el('div', { class: 'info-line dim' }, 'A percentage is of the rank-30 number; flat amounts are added after.') : null].filter(Boolean);
  };
  const card = (title, ...nodes) => ({ title: title.toUpperCase(), pages: [nodes.flat(Infinity).filter(Boolean).concat(legend ? [infoLegend()] : [], srcOf())] });
  const pct0 = x => infoFix(0)((Number(x) || 0) * 100);
  const pctT = x => pct0(x) + '%';   // (the sign goes with each of the two numbers)
  switch (key) {
    case 'health': {
      // Effective health with one thing after another (both ends), then what the build regenerates.
      const layers = I.ehpLayers(ctx.survival, ctx.adaptation), layersOn = sv1 ? I.ehpLayers(sv1, ctx.adaptation) : [], regen = ctx.regen || [];
      const rows = layers.map(l => { const o = layersOn.find(x => x.key === l.key); return el('div', { class: 'info-stat' }, el('span', { class: 'info-stat-name' }, l.label), el('span', { class: 'info-stat-value' }, ...two(l.value, o ? o.value : null, infoFix(0)))); });
      const first = [infoP('What the Warframe has left when its shields are down. This is how much damage it takes to bring it down from full, counting one thing after another:'),
        ...rows,
        ...layers.filter(l => l.note && l.key !== 'health').map(l => el('div', { class: 'info-line dim' }, l.label + ': ' + l.note + '.')),
        ctx.adaptation ? null : el('div', { class: 'info-line dim' }, 'Adaptation is not on this build.'),
        legend ? infoLegend() : null, ...srcOf()];
      const total = I.regenTotal(regen), grows = total.most > total.start + 1e-9;
      const second = [infoHead('Health regeneration'),
        ...(regen.length ? regen.map(x => el('div', { class: 'info-stat' }, el('span', { class: 'info-stat-name' }, x.name + (x.condition ? ' (' + x.condition + ')' : '')), el('span', { class: 'info-stat-value' }, infoNum(x.perSecond, 1), ...(x.most ? [' to ', infoNum(x.most, 1)] : []), ' a second')))
          : [el('div', { class: 'info-line dim' }, 'Nothing on this build regenerates health by itself.')]),
        regen.length && total.start ? infoPoint('Without doing anything: ', infoNum(total.start, 1), ' health a second', grows ? [' as a mission starts, rising to ', infoNum(total.most, 1), ' as it goes on'] : '',
          s.health ? [': full health in ', ...infoBoth(s.health / total.start, s1 && differs(s.health, s1.health) ? s1.health / total.start : null, infoFix(0)), ' s', grows ? [', later ', infoNum(s.health / total.most, 0), ' s'] : '', '.'] : '.') : null,
        regen.some(x => !x.always) ? el('div', { class: 'info-line dim' }, 'An ability\'s healing counts only while the ability is up, so it is not in that sum.') : null,
        infoHead('Adaptation'),
        ctx.adaptation ? infoP('Each hit adds ', infoNum(ctx.adaptation.perStack * 100, 0), '% resistance to that hit\'s damage type for ', infoNum(ctx.adaptation.seconds, 0), ' s, up to ', infoNum(ctx.adaptation.cap * 100, 0),
          '%. Every damage type builds and runs out on its own, a new hit of a type starts its time again, and the mod\'s rank changes the step and the time, not the most it reaches. It multiplies with armour and other reductions, covers health and shields, and builds but does not protect while Overguard takes the hits.')
          : infoP('Not fitted. It would add resistance to each damage type you are hit by, up to 90% of that type.')];
      return { title: 'HEALTH', pages: [first.flat(Infinity).filter(Boolean), second.flat(Infinity).filter(Boolean)] };
    }
    case 'shield': {
      if (!s.shield) return card('Shield', infoP('This Warframe has no shields.'));
      // The gate and the recharge with this build's mods and arcanes, cut to one decimal as the game writes them; and
      // the same on the shields the build has with every conditional on.
      const sv = ctx.survival || {}, sm = sv.shieldMods || { sources: [] };
      const gate = sv.gate ? sv.gate.seconds : (S ? S.shieldGate(s.shield, { hildryn: /^Hildryn/.test(ctx.frame || '') }) : 0);
      const re = sv.recharge || (S ? S.shieldRecharge(s.shield) : null);
      const gate1 = sv1 && sv1.gate ? sv1.gate.seconds : null, re1 = (sv1 && sv1.recharge) || null;
      const cut = x => infoFix(1)(I.cut1(x));
      return card('Shield', infoP('Shields take the damage before health does and halve it. ', infoType('Toxin'), ' goes straight past them.'),
        gate ? infoPoint('When the shields break you cannot be hurt for ', ...two(I.cut1(gate), gate1 == null ? null : I.cut1(gate1), infoFix(1)), ' s, or until any shield is back.', sv.gate && sv.gate.catalyzing ? ' (Catalyzing Shields sets this.)' : ' More shields make it last longer.') : null,
        re ? infoPoint('They start to recharge ', infoNum(I.cut1(re.delayPartial), 1), ' s after the last hit (', infoNum(I.cut1(re.delay), 1), ' s after they broke).') : null,
        re ? infoPoint('They recharge ', ...two(I.cut1(re.perSecond), re1 ? I.cut1(re1.perSecond) : null, infoFix(1)), ' a second: full again in ', ...two(re.fullSeconds, re1 ? re1.fullSeconds : null, infoFix(1)), ' s. The rate grows with the shields.') : null,
        sm.sources.length ? el('div', { class: 'info-line dim' }, 'Counted: ' + sm.sources.map(x => x.name + ' (' + [x.recharge ? '+' + Math.round(x.recharge * 100) + '% recharge' : '', x.delay ? '-' + Math.round(x.delay * 100) + '% delay' : ''].filter(Boolean).join(', ') + ')').join('; ') + '.') : null);
    }
    case 'armor': {
      const red = S ? S.armorReduction(s.armor) : 0, red1 = S && s1 ? S.armorReduction(s1.armor) : null;
      return card('Armor', infoP('Armour takes a share off the damage to health. It does nothing for shields.'),
        infoPoint('Damage to health is cut by ', ...two(red, red1, pctT), '.'),
        infoPoint('Each point adds less than the one before: twice the armour is not twice the protection.'));
    }
    case 'energy':
      if (!s.energy) return card('Energy', infoP('This Warframe does not use energy.'));
      return card('Energy', infoP('What abilities are paid from. This is the most the Warframe can hold.'),
        infoPoint('It can hold ', ...two(s.energy, s1 ? s1.energy : null, infoFix(0)), '.'),
        infoPoint('Capacity left unused on the mod screen is added to the energy you start a mission with.'),
        infoPoint('Abilities cost ', ...two(I.costShare(a.efficiency), a1 ? I.costShare(a1.efficiency) : null, pctT), ' of their listed energy at this Efficiency.'));
    case 'sprint':
      return card('Sprint speed', infoP('How fast the Warframe runs: a multiplier on the standard speed.'), infoPoint('x', ...two(s.sprint, s1 ? s1.sprint : null, infoFix(2)), ' the standard speed.'));
    case 'effective':
      return card('Effective health', infoP('Pantheon\'s own number: the damage it takes to bring the Warframe down from full, counting health behind its armour and its shields.'),
        ctx.survival ? infoPoint(...two(ctx.survival.effectiveHealth, sv1 ? sv1.effectiveHealth : null, infoFix(0)), ' damage.') : null,
        infoPoint('The game does not show this; the planner uses it for Survival.'));
    case 'strength':
      return card('Ability strength', infoP('Scales what abilities do: damage, healing, buffs and many effects. The ability cards below show which numbers it moves.'),
        infoPoint(...two(a.strength, a1 ? a1.strength : null, pctT), '.'));
    case 'duration':
      return card('Ability duration', infoP('Scales how long abilities last. For an ability you keep running, a longer duration also lowers the energy it drains each second.'),
        infoPoint(...two(a.duration, a1 ? a1.duration : null, pctT), '.'));
    case 'range':
      return card('Ability range', infoP('Scales how far abilities reach: radius, cast distance and the like.'), infoPoint(...two(a.range, a1 ? a1.range : null, pctT), '.'));
    case 'efficiency':
      return card('Ability efficiency', infoP('Lowers what abilities cost.'),
        infoPoint('Abilities cost ', ...two(I.costShare(a.efficiency), a1 ? I.costShare(a1.efficiency) : null, pctT), ' of their listed energy.'),
        infoPoint('The game stops at 175% Efficiency: a quarter of the cost. Below 25% Efficiency nothing costs more than 175%.'));
    case 'castSpeed':
      // (s57) ctx.castSpeed: [arsenal, all on] (PantheonAbilities.buildStats' castSpeed).
      return card('Casting speed', infoP('How fast the Warframe plays an ability\'s cast. 100% is normal; 150% casts in two thirds of the time. The game\'s upgrade screen does not show it.'),
        infoPoint(...two((ctx.castSpeed || [1])[0], (ctx.castSpeed || [])[1], pctT), '.'));
    default: return null;
  }
}

// The Rank Bonuses card: what the Warframe gained by rank 30.
function rankBonusInfo(gains, rank) {
  const lines = PantheonInfo.rankBonuses(gains);
  return { title: 'RANK ' + (rank == null ? 30 : rank), pages: [[infoHead(rank != null && rank < 30 ? 'Bonuses at rank 30' : 'Current bonuses'),
    ...(lines.length ? lines.map(l => el('div', { class: 'info-line info-bonus' }, l)) : [el('div', { class: 'info-line dim' }, 'None.')])]] };
}

// An ability's card: its description, then every number of it at its top rank, with what the build makes of it (green
// when the build made it better, grey when worse or only different), then a section for each augment that is fitted.
// o: { ability (the wiki table's entry, with its name), stats (the build's ability stats as multipliers), augments
// ([{ mod, rank }]: the build's mods that are this ability's augments), helminth (true: put in by the Helminth),
// statsOn (the ability stats with every conditional of the build on: a number they move gets "(all on: N)") }.
function abilityInfo(o) {
  const I = PantheonInfo, A = PantheonAbilities, a = o.ability, rank = A.rankCount(a) - 1;
  let rows = [];
  try { const res = A.withRules(a, rank, o.stats, { helminth: !!o.helminth }); rows = (res && res.rows) || A.scaled(a, rank, o.stats).rows; } catch (e) { rows = A.scaled(a, rank, o.stats).rows; }
  let rowsOn = [];
  if (o.statsOn) { try { const res = A.withRules(a, rank, o.statsOn, { helminth: !!o.helminth }), onRows = (res && res.rows) || []; rowsOn = I.labelsApart(onRows.map(I.abilityRow), onRows.map(r => r.tab || '')); } catch (e) { rowsOn = []; } }
  let legend = false;
  const fmt = (v, unit) => (v == null ? '' : (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100).toLocaleString(PantheonFormat.locale()) + (unit === '%' || unit === 'm' || unit === 's' ? unit : unit ? ' ' + unit : ''));
  const lines = I.labelsApart(rows.map(I.abilityRow), rows.map(r => r.tab || '')).map((r, i) => Object.assign(r, { on: rowsOn[i] && rowsOn[i].label === r.label && rowsOn[i].value != null && Math.abs(rowsOn[i].value - r.value) > 1e-6 * Math.max(1, Math.abs(r.value)) ? rowsOn[i].value : null, onMax: rowsOn[i] && rowsOn[i].label === r.label ? rowsOn[i].valueMax : null }))
    .filter(r => r.label && r.base != null).map(r => {
      // A number with a low and a high end: both, "10 - 40" (what it starts at, and what it grows to).
      const span = (lo, hi, unit) => (hi == null ? fmt(lo, unit) : fmt(lo, '') + ' \u2013 ' + fmt(hi, unit));
      return el('div', { class: 'info-stat' }, el('span', { class: 'info-stat-name' }, r.label + (r.baseMax != null ? ' (start \u2013 most)' : '')),
        el('span', { class: 'info-stat-value' }, el('span', { class: r.changed ? 'info-was' : 'info-now' }, span(r.base, r.baseMax, r.changed ? '' : r.unit)),
          r.changed ? el('span', { class: 'info-arrow', 'aria-label': 'becomes' }, ' ▸ ') : null, r.changed ? el('b', { class: r.better ? 'info-good' : 'info-flat' }, span(r.value, r.valueMax, r.unit)) : null,
          r.on != null ? ((legend = true), el('span', { class: 'info-on' }, ' (all on: ', el('b', { class: 'info-good' }, span(r.on, r.onMax, r.unit)), ')')) : null));
    });
  // (s52) An ability of several parts (Final Verse's four stories, The Lost's three, Elemental Ward's elements: the
  // wiki page's tabs, kept on each row as `tab`) gets a page a part, turned with Tab or the pips like every card.
  const lineTabs = rows.map((r, n) => ({ row: I.abilityRow(r), tab: r.tab || '' })).filter(x => x.row.label && x.row.base != null).map(x => x.tab);
  const tabNames = lineTabs.filter((t, n) => t && lineTabs.indexOf(t) === n);
  const augNodes = [];
  for (const g of o.augments || []) {
    augNodes.push(el('div', { class: 'info-section info-augment' }, g.mod.name));
    // Its numbers with this build's ability stats (a percentage by Strength, seconds by Duration, metres by Range), as
    // the game's own card shows them.
    let scaled = false;
    const num = (v, unit) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale()) + unit;
    for (const l of PantheonBlocks.statLines(g.mod, g.rank)) {
      const parts = I.scaleAugment(l, o.stats), partsOn = o.statsOn ? I.scaleAugment(l, o.statsOn) : null;
      augNodes.push(el('div', { class: 'info-line' }, ...parts.flatMap((x, i) => {
        if (x.text != null) return [x.text];
        const moved = Math.abs(x.value - x.base) > 1e-6 * Math.max(1, x.base), y = partsOn && partsOn[i] && partsOn[i].value != null ? partsOn[i].value : null;
        const more = y != null && Math.abs(y - x.value) > 1e-6 * Math.max(1, x.value);
        if (moved || more) scaled = true;
        return [el('span', { class: moved ? 'info-was' : 'info-now' }, num(x.base, moved ? '' : x.unit)), moved ? el('span', { class: 'info-arrow', 'aria-label': 'becomes' }, ' \u25b8 ') : null, moved ? el('b', { class: 'info-good' }, num(x.value, x.unit)) : null,
          more ? el('span', { class: 'info-on' }, ' (all on: ', el('b', { class: 'info-good' }, num(y, x.unit)), ')') : null].filter(Boolean);
      })));
    }
    if (scaled) augNodes.push(el('div', { class: 'info-line dim' }, 'Scaled by this build: percentages by Strength, seconds by Duration, metres by Range. That is the rule most augments follow; one that does not scale would read too high here.'));
  }
  // (s52, the owner) What an augment adds stands apart from the ability's own numbers, inside a horizontal bracket.
  const augBox = augNodes.length ? [el('div', { class: 'info-bracket', 'aria-hidden': 'true' }), ...augNodes, el('div', { class: 'info-bracket info-bracket-end', 'aria-hidden': 'true' })] : [];
  const title = String(a.name || a.page || '').toUpperCase(), sub = (o.helminth ? 'From the Helminth \u00b7 ' : '') + 'Max rank';
  const wrapAug = () => (augNodes.length ? [el('div', { class: 'info-augment-box' }, ...augBox.map(n => n.cloneNode(true)))] : []);
  if (tabNames.length < 2) return infoStale({ title, sub, pages: [[infoP(I.plain(a.description)), ...lines].concat(legend ? [infoLegend()] : [], augNodes.length ? [el('div', { class: 'info-augment-box' }, ...augBox)] : [])] }, typeof updateAbilityWarning === 'function' ? updateAbilityWarning(a.name) : '');
  const own = lines.filter((_, n) => !lineTabs[n]);
  const pages = tabNames.map((t, n) => [el('div', { class: 'info-section' }, t + ' (' + (n + 1) + ' of ' + tabNames.length + ')'), ...(n === 0 ? [infoP(I.plain(a.description))] : []), ...own.map(x => x.cloneNode(true)),
    ...lines.filter((_, m) => lineTabs[m] === t)].concat(legend ? [infoLegend()] : [], wrapAug()));
  return infoStale({ title, sub, pages }, typeof updateAbilityWarning === 'function' ? updateAbilityWarning(a.name) : '');
}

// The passive's icon: Pantheon's own drawing in the shape of the game's (a crest with a figure in it); the game's own
// picture of it is not in DE's picture list.
function passiveGlyph() {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'bench-kit-glyph'); svg.setAttribute('aria-hidden', 'true');
  const path = (d, cls) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); svg.append(p); };
  path('M12 2.2 L20.2 7.4 V15.6 Q20.2 18 18.2 19.2 L12 22 L5.8 19.2 Q3.8 18 3.8 15.6 V7.4 Z', 'glyph-line');
  path('M12 6.6 L16.2 9.8 V15.4 H13.6 V12.6 Q13.6 11.2 12 11.2 Q10.4 11.2 10.4 12.6 V15.4 H7.8 V9.8 Z', 'glyph-fill');
  return svg;
}

// An Incarnon evolution's card. The first evolution is the form itself: what it takes to enter and what it is.
// o: { tier (1...), perk (a chosen perk, or null), name, weapon, melee, form (a melee weapon's form), hasFormStats }.
function evolutionInfo(o) {
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'], title = 'EVOLUTION ' + ROMAN[o.tier - 1];
  // What the evolution does, every line of it as the wiki's page gives it (o.lines), also what Pantheon does not
  // count; then what Pantheon counts of it.
  const said = (o.lines || []).map(l => infoPoint(l));
  if (o.tier > 1) {
    if (!o.perk) return { title, sub: 'Not chosen', pages: [[infoP('Click to choose this evolution.')]] };
    const counted = PantheonIncarnon.perkText(o.perk);
    return { title, sub: o.perk.name, pages: [[...said, el('div', { class: 'info-line dim' }, counted ? 'Pantheon counts: ' + counted + '.' : 'Pantheon counts nothing of this in its numbers.')]] };
  }
  const f = o.form;
  const nodes = said.length ? said.slice()
    : o.melee ? [infoP('Unlocks the Incarnon form of ', o.weapon, '.'), f && f.entry ? infoPoint('Enter it with ', f.entry, '.') : null, f && f.extra ? infoPoint(f.extra.charAt(0).toUpperCase() + f.extra.slice(1), '.') : null]
    : [infoP('Unlocks the Incarnon form of ', o.weapon, '.'), infoPoint('Headshots charge it; alt fire then changes the weapon into its Incarnon form.'), infoPoint('The form lasts until its charge is used up.')];
  if (o.melee && f && f.seconds) nodes.push(infoPoint('It lasts ', infoNum(f.seconds, 0), ' s.'));
  if (!o.melee && o.hasFormStats) nodes.push(infoPoint('Its numbers are under "Incarnon Form" in the stats on the left.'));
  nodes.push(el('div', { class: 'info-line dim' }, 'This evolution has no choice: it comes with the weapon\'s Incarnon.'));
  return { title, sub: 'Incarnon form', pages: [nodes.filter(Boolean)] };
}

// A Warframe's passive: its text from the wiki table.
function passiveInfo(frameName, text) {
  const w = typeof updateFrameWarnings === 'function' ? updateFrameWarnings(frameName, []).find(x => /passive$/.test(x.ability)) : null;
  return infoStale({ title: 'PASSIVE', sub: frameName, pages: [[infoP(PantheonInfo.plain(text) || 'No passive is recorded for this Warframe.')]] }, w ? w.text : '');
}
// (s57) A card whose numbers rest on rules Pantheon wrote by hand that the last game update or the wiki may have
// overtaken: the warning goes at the top of its first page.
function infoStale(card, warning) {
  if (warning && card && card.pages && card.pages[0]) card.pages[0].unshift(el('div', { class: 'info-line info-bad', role: 'status' }, '\u26a0 ' + warning));
  return card;
}

// ---- Every other hover text (session s53; the owner asked that all hover tips be Pantheon's own cards, paged) ----
// About 130 places give a plain `title`, which the browser shows as its own one-line tooltip. This turns each into
// the info card the moment it is pointed at or reached with the keyboard: the words move from `title` to `data-tip`
// (so the browser's tooltip does not show as well), a long text is cut into pages at its sentences, and Tab or the
// pips turn them as on every other card. Nothing has to change where the titles are written.
// A text in pages of about `size` letters, never cutting a sentence.
function infoPlainPages(text, size) {
  const max = size || 220, parts = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/), pages = [];
  let cur = '';
  for (const p of parts) {
    if (!p) continue;
    if (cur && (cur + ' ' + p).length > max) { pages.push(cur); cur = p; } else cur = cur ? cur + ' ' + p : p;
  }
  if (cur) pages.push(cur);
  return pages;
}
// (2026-12-19, the owner: "There's too many hover info boxes, they need to be removed from places where they're too
// redundant or get in the way of clicking on things.") The rules a plain hover text keeps (the audit:
// pantheon-notes/design/tooltips-audit.md): it comes after the pointer has rested PANTHEON_TIP_DELAY ms, not at once;
// a press anywhere puts it away (and one waiting is dropped); none while a menu, a list or a picker is open; none in
// the taskbar's and the Start menu's lists, the desktop's icons and menus (TIP_FREE); none that only says what the
// thing already shows in words (tipSaysNothing). A keyboard user still gets it at once, on the keyboard's focus only (a
// click gives focus too, and its card would come over what was clicked). What a hidden or left-out tip said stays
// with a screen reader (adopt: the name, else the description).
const PANTHEON_TIP_DELAY = 600;
const PANTHEON_TIP_FREE = '#deskBar, #deskTasks, #sideMenu, .desk-icons, .desk-menu, #deskWorldPop';
const PANTHEON_OPEN_POPUPS = '.desk-pop, .desk-menu, .bg-polmenu, .desk-world.open, #sideMenu:not([hidden]), .world-tab.open, #boosterButton[aria-expanded="true"], [role="listbox"]:not([hidden])';
function tipSaysNothing(node, text) {
  const norm = v => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const t = norm(text);
  if (!t) return true;
  // (its visible words only: an icon's button keeps the tip that names it, though its aria-label says the same)
  // (bug hunt 4) unless those words are cut off on screen (an ellipsis, a two-line clamp): then the tip shows them whole
  if (t === norm(node.textContent)) return !pantheonCutOff(node);
  // (round 2, the owner: "There's still too many hover info boxes") a picture or a mark with no words of its own
  // whose tip is the words shown right beside it, as a picture next to its item's name: the first wrapper up that has
  // words decides
  if (!norm(node.textContent)) {
    for (let p = node.parentElement, up = 0; p && up < 2; p = p.parentElement, up++) {
      const near = norm(p.textContent);
      // (bug hunt 4) The name shown whole by one of the words beside it, not as part of a longer name: a Lex's
      // picture beside "Lex Prime" keeps its tip.
      if (near) return near.length <= 160 && near.includes(t) && (Array.from(p.childNodes).some(c => c.nodeType === 3 && norm(c.textContent) === t)
        || Array.from(p.querySelectorAll('*')).some(c => !c.contains(node) && norm(c.textContent) === t));
    }
  }
  return false;
}
// The name of a button that shows no words (a symbol, a picture or nothing), from its aria-label; '' for one with words.
function pantheonIconName(n) {
  if (!n || !n.getAttribute || !(n.tagName === 'BUTTON' || n.getAttribute('role') === 'button' || (n.tagName === 'A' && n.hasAttribute('href')))) return '';
  const name = (n.getAttribute('aria-label') || '').trim();
  return name && !/[\p{L}\p{N}]/u.test(n.textContent || '') ? name : '';
}
// Whether an element's words run past its box (cut off by an ellipsis or a line clamp).
function pantheonCutOff(n) {
  return !!n && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1);
}
// Where a floating card for `node` goes: the open modal dialog it is in (the browser draws that above everything on
// the page, a card on the page included), else the page's body.
function pantheonLayerOf(node) {
  const d = node && node.closest ? node.closest('dialog[open]') : null;
  return d || document.body;
}
function pantheonPopupOpen() { return typeof document !== 'undefined' && !!document.querySelector(PANTHEON_OPEN_POPUPS); }
(function () {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  // The nearest thing under the pointer that carries a plain hover text; null inside the card itself, inside
  // something that has a card of its own, on a pick list's entries (the browser draws those) or in TIP_FREE.
  const find = t => {
    let n = t && t.nodeType === 1 ? t : t && t.parentElement;
    if (n && n.closest && n.closest(PANTHEON_TIP_FREE)) return null;
    for (let depth = 0; n && n !== document.body && depth < 12; depth++, n = n.parentElement) {
      if (n.id === 'infoCard' || (n.classList && n.classList.contains('has-info'))) return null;
      if (n.tagName === 'OPTION' || n.tagName === 'SELECT' || n.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      if ((n.hasAttribute('title') && n.getAttribute('title')) || (n.dataset && n.dataset.tip && !n.dataset.tipFromName)) return n;
      // (bug hunt 4) An icon's button (a symbol, a picture or nothing for words) is named by its hover box: the cuts
      // left many with only their aria-label (the close and move marks, the voice and rank buttons), so its name is
      // shown, read fresh each time (a mute button's name changes as it is pressed).
      const name = pantheonIconName(n);
      if (name) { n.dataset.tip = name; n.dataset.tipFromName = '1'; return n; }
    }
    return null;
  };
  const adopt = n => {
    const t = n.getAttribute('title');
    if (!t) return;
    n.dataset.tip = t; delete n.dataset.tipFromName;
    n.removeAttribute('title');
    // What the title told a screen reader is kept: as the name of a thing with no words of its own, else as its description.
    if (!n.getAttribute('aria-label') && !(n.textContent || '').trim()) n.setAttribute('aria-label', t);
    else if (!n.getAttribute('aria-description') && !tipSaysNothing(n, t)) n.setAttribute('aria-description', t);
  };
  const make = n => {
    const text = n.dataset.tip || '';
    if (!text) return null;
    let label = (n.getAttribute('aria-label') || n.textContent || '').replace(/\s+/g, ' ').trim();
    if (label === text || label.length > 48) label = '';
    return { title: label, pages: infoPlainPages(text).map(p => [el('p', {}, p)]) };
  };
  let waiting = null, waitFor = null;
  const drop = () => { clearTimeout(waiting); waiting = null; waitFor = null; };
  const open = (n, how) => {
    adopt(n);
    if (tipSaysNothing(n, n.dataset.tip) || pantheonPopupOpen()) return;
    if (infoCard.anchor() !== n || !infoCard.isOpen()) infoCard.show(n, () => make(n), how);
  };
  const show = (e, how) => {
    const n = find(e.target);
    if (!n) { if (how === 'hover') drop(); return; }
    adopt(n);
    if (how === 'focus') {
      // a click's focus is no reason for a card; the keyboard's is
      let kb = true; try { kb = n.matches(':focus-visible') || e.target.matches(':focus-visible'); } catch (x) { }
      if (kb) open(n, how);
      return;
    }
    if (infoCard.anchor() === n && infoCard.isOpen()) return;
    if (waitFor === n) return;
    drop();
    waitFor = n;
    waiting = setTimeout(flush, PANTHEON_TIP_DELAY);
  };
  // The waiting tip now (when its time is up; the tests call it rather than wait).
  const flush = () => { const w = waitFor; drop(); if (w && w.isConnected) open(w, 'hover'); };
  window.pantheonTipFlush = flush;
  document.addEventListener('mouseover', e => show(e, 'hover'));
  document.addEventListener('focusin', e => show(e, 'focus'));
  // The pointer gone off a tip still waiting: it is dropped.
  document.addEventListener('mouseout', e => { if (waitFor && !(e.relatedTarget && waitFor.contains(e.relatedTarget))) drop(); });
  // A press puts a plain hover text away (and drops one waiting): it is never over what is being clicked or dragged.
  document.addEventListener('pointerdown', e => {
    drop();
    const a = infoCard.anchor();
    if (a && a.dataset && a.dataset.tip && !(document.getElementById('infoCard') || { contains: () => false }).contains(e.target)) infoCard.hide();
  }, true);
  document.addEventListener('focusout', e => { const a = infoCard.anchor(); if (a && a.dataset && a.dataset.tip && (a === e.target || a.contains(e.target))) infoCard.hide(); });
})();
