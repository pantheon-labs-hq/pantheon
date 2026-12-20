// (2026-12-19) Tests for what a walkthrough of Pantheon on a copy of a real account found (the page side). Every
// account, item and number here is made up. Code of a page file that is not loaded here is read from the file and run
// against made-up state, as hephaestus-speed.tests.js does. Sends nothing anywhere.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  // A top-level function of a page file, by its name: its text up to the next line that starts a top-level function.
  const fnText = (src, name) => {
    const at = src.indexOf('\nfunction ' + name + '(');
    if (at < 0) return '';
    const end = src.indexOf('\nfunction ', at + 10);
    return src.slice(at, end < 0 ? src.length : end);
  };
  const heph = read('/js/hephaestus.js');

  // ---- B8: "was ▸ now" on a heavy attack's and a slam's damage types ----
  // The bench's rows of an attack other than the normal one (heavy attack, slam) are compared with the same row of
  // the weapon with nothing fitted: a damage type with that type, the total with the total. Each type row of a heavy
  // attack showed the attack's total as its "was" (made-up numbers: Impact "900 ▸ 600" with no mods).
  T('walkthrough B8: a heavy attack\'s and a slam\'s damage-type rows compare with the same type with nothing fitted, not with the attack\'s total', () => {
    const code = fnText(heph, 'forgeBenchSameIn');
    if (!code) return false;
    const sameIn = new Function(code + '\nreturn forgeBenchSameIn;')();
    const attack = (kind, types, total) => ({ kind, types: types.map(([type, value]) => ({ type, value, full: value })), total, totalFull: total, own: [] });
    const shown = { index: 0, attacks: [attack('normal', [['Impact', 300]], 300), attack('heavy', [['Impact', 600], ['Slash', 300]], 900), attack('slam', [['Impact', 90]], 90)] };
    const bare = [{ index: 0, stats: [{ key: 'critChance', value: 0.2, full: 0.2 }], attacks: [attack('normal', [['Impact', 300]], 300), attack('heavy', [['Impact', 600], ['Slash', 300]], 900), attack('slam', [['Impact', 90]], 90)] }];
    const heavy = shown.attacks[1], slam = shown.attacks[2];
    const imp = sameIn(bare, shown, heavy, 'type:Impact'), sl = sameIn(bare, shown, heavy, 'type:Slash'), tot = sameIn(bare, shown, heavy, 'damage');
    const slamImp = sameIn(bare, shown, slam, 'type:Impact'), none = sameIn(bare, shown, heavy, 'type:Heat'), normal = sameIn(bare, shown, shown.attacks[0], 'critChance');
    return imp.value === 600 && sl.value === 300 && tot.value === 900 && slamImp.value === 90 && none.value === 0 && normal.value === 0.2 &&
      sameIn([], shown, heavy, 'type:Impact') === null && sameIn(null, shown, heavy, 'damage') === null;
  });

  // ---- B6: your own MOA, Hound or Archwing opened from the Companion tab's (or the vehicle tab's) picker ----
  // It opened bare (no core or bracket, every slot polarity "none") though the account lists its parts and Forma: they
  // were put on only from the Loadout tab. The picker now finds your copy (gearOwnCopy) and puts it on the bench the
  // way the Loadout tab does (fromConfig with your copy: parts, Forma and its first config).
  const comp = read('/js/hephaestus-companion.js');
  T('walkthrough B6: your own copy of a bench item is found by the id the bench knows it by, with its first config (config A, else the first kept)', () => {
    const code = fnText(comp, 'gearOwnCopy');
    if (!code) return false;
    const own = new Function(code + '\nreturn gearOwnCopy;')();
    // benchId as the engine's: a MOA or Hound by its head part, anything else by its type.
    const benchId = a => (/MoaPetPowerSuit$/.test(a.type) ? a.picture : a.type);
    const moa = { source: 'MoaPets', type: '/Made/Up/MoaPets/MoaPetPowerSuit', picture: '/Made/Up/MoaPetParts/MoaPetHeadOne', parts: ['Madeup Core', 'Madeup Gyro'], polarity: [{ Slot: 0, Value: 'AP_ATTACK' }], builds: [{ config: 2, mods: [] }, { config: 0, mods: [{ type: '/Made/Up/ModA', rank: 3 }] }] };
    const wing = { source: 'SpaceSuits', type: '/Made/Up/Wing', picture: '/Made/Up/Wing', builds: [] };
    const frame = { source: 'Suits', type: '/Made/Up/MoaPetParts/MoaPetHeadOne' };
    const arsenal = [frame, null, moa, wing];
    const a = own(arsenal, /^(Sentinels|KubrowPets|MoaPets)$/, '/Made/Up/MoaPetParts/MoaPetHeadOne', benchId);
    const b = own(arsenal, /^(SpaceSuits|MechSuits)$/, '/Made/Up/Wing', benchId);
    const none = own(arsenal, /^(Sentinels|KubrowPets|MoaPets)$/, '/Made/Up/Other', benchId);
    return a.own === moa && a.cfg === moa.builds[1] && b.own === wing && b.cfg === null && none.own === null && none.cfg === null &&
      own(null, /x/, 'y', benchId).own === null && own(arsenal, /^(SpaceSuits)$/, '', benchId).own === null;
  });
  T('walkthrough B6: the picker puts your copy on the bench with fromConfig (its parts, Forma and config), and the bench draws the capacity bar of the weapon and Laika screens', () => {
    const at = comp.indexOf('pick.addEventListener(\'change\'', comp.indexOf('walkthrough B6) One of yours')), part = at < 0 ? '' : comp.slice(at, comp.indexOf('\n', comp.indexOf('redraw(); });', at) + 1) + 1);
    return /gearOwnCopy\(/.test(part) && /fromConfig\(idx, x, mine\.cfg/.test(part) && /own: mine\.own/.test(part) && /capacityBar\(fit\)/.test(comp);
  });

  // ---- B5: the Forma on an exalted melee weapon's built-in stance slot (Valkyr's Talons) ----
  // The built-in stance put its own polarity on the slot over the account's Forma there.
  T('walkthrough B5: a built-in stance\'s slot takes the polarity Forma gave it, else the stance\'s own', () => {
    if (typeof frameBuiltInStanceSlot !== 'function') return false;
    const st = { mod: { name: 'Made Up Stance' }, rank: 3, polarity: 'AP_ATTACK' };
    const forma = frameBuiltInStanceSlot(st, 'AP_TACTIC'), own = frameBuiltInStanceSlot(st, ''), none = frameBuiltInStanceSlot(null, 'AP_TACTIC');
    const frame = read('/js/hephaestus-frame.js');
    return forma.polarity === 'AP_TACTIC' && forma.mod === st.mod && forma.rank === 3 && own.polarity === 'AP_ATTACK' && none === null &&
      frameBuiltInStanceSlot(st, 'AP_UNIVERSAL').polarity === 'AP_ATTACK' && frameBuiltInStanceSlot(st, 7).polarity === 'AP_ATTACK' &&
      /const stanceSlot = stance \? frameBuiltInStanceSlot\(stance, st\.polarities\.stance\)/.test(frame);
  });

  // ---- B2: an info card stuck on the screen ----
  // A card shown by the keyboard's (or a click's) focus left only on blur, so it stayed across scrolling, a Warframe
  // picked (its row drawn away) and a tab changed (Khora's "Total damage" over the Weapon tab). It now closes when its
  // stat is drawn away or hidden (a look while it is open: infoCard.check) and when what holds the stat scrolls.
  T('walkthrough B2: an info card closes when its stat is drawn away, hidden, or scrolled with what holds it; a scroll elsewhere leaves it', () => {
    if (typeof infoCard === 'undefined' || typeof infoCard.check !== 'function') return false;
    const card = () => ({ title: 'TOTAL DAMAGE', pages: [[el('p', {}, 'made up')]] });
    const holder = el('div', {}), other = el('div', {});
    document.body.append(holder, other);
    const open = () => { const row = infoTip(el('div', {}, 'Total damage'), card); holder.append(row); row.dispatchEvent(new FocusEvent('focus')); return row; };
    try {
      let row = open();
      const shown = infoCard.isOpen() && infoCard.check() === true;
      row.remove();
      const gone = infoCard.check() === false && !infoCard.isOpen();
      row = open(); row.hidden = true;
      const hid = infoCard.check() === false;
      row = open(); other.dispatchEvent(new Event('scroll'));
      const elsewhere = infoCard.isOpen() && infoCard.anchor() === row;
      holder.dispatchEvent(new Event('scroll'));
      const scrolled = !infoCard.isOpen();
      row = open(); document.dispatchEvent(new Event('scroll'));
      const page = !infoCard.isOpen();
      return shown && gone && hid && elsewhere && scrolled && page && infoCard.check() === false;
    } finally { infoCard.hide(); holder.remove(); other.remove(); }
  });

  // ---- B4: "Ability buffs" under an exalted or carried melee weapon ran under its slots 5 to 8 ----
  // The ticks sat in the 252 px column of the weapon's numbers, each tick on one line, so a long one ran on under the
  // taller melee grid (Stena-Zix, Venari's claws, Whipclaw). They are a row of their own under the numbers and the grid.
  T('walkthrough B4: an extra weapon\'s ability-buff ticks are a row after its numbers and slots, where a tick may wrap', () => {
    const frame = read('/js/hephaestus-frame.js'), css = (() => { const x = new XMLHttpRequest(); x.open('GET', '../../app/css/pantheon.css', false); x.send(); return x.responseText || ''; })();
    const at = frame.indexOf('const drawExtra = x =>'), end = frame.indexOf('const drawCompanionExtra', at), code = at < 0 ? '' : frame.slice(at, end);
    return !!code && !/stats = el\('div', \{\}, stats, ticks\)/.test(code) && /el\('div', \{ class: 'bench-body' \}[\s\S]*\}\)\(\)\)\),\s*extraTicks \? el\('div', \{ class: 'extra-buffs' \}, extraTicks\) : null\);/.test(code) &&
      /\.extra-buffs \.lo-buff \{[^}]*white-space: normal/.test(css);
  });

  // ---- B7: the polarity mark on a companion's slot sat over the slot's top edge, half hidden ----
  // The slot button has line-height 0 (for its card), and the mark was an inline line of it: half its height went above
  // the slot. It is now placed inside the slot's top left corner, clear of a card's drain.
  T('walkthrough B7: a companion slot\'s polarity mark is placed inside the slot\'s top corner, on a line of its own height', () => {
    const css = (() => { const x = new XMLHttpRequest(); x.open('GET', '../../app/css/pantheon.css', false); x.send(); return x.responseText || ''; })();
    const slot = (css.match(/\n\.comp-slot \{([^}]*)\}/) || [])[1] || '', mark = (css.match(/\n\.comp-slot-pol \{([^}]*)\}/) || [])[1] || '';
    const px = k => { const m = new RegExp('(^|;)\\s*' + k + ':\\s*(-?\\d+)px').exec(mark); return m ? Number(m[2]) : NaN; };
    return /position: relative/.test(slot) && /position: absolute/.test(mark) && px('top') >= 0 && (px('left') >= 0 || px('right') >= 0) && /line-height: 1(\.\d+)?;/.test(mark) && /z-index: [1-9]/.test(mark) && /pointer-events: none/.test(mark);
  });

  // ---- A weapon's kill time: "18 s" on the target card, "6.2 s" in the summary line (made-up numbers) ----
  // Both were right: the card's is hits only (no status, no reloads), the line's from the fight with status effects and
  // reloads (a Heavy Gunner's armour stripped by Heat). The line said neither; it now says which, and gives both.
  T('walkthrough: the summary line says its kill time counts status effects and reloads, beside the hits-only time the target card gives', () => {
    const code = fnText(heph, 'forgeHeadline');
    if (!code) return false;
    const fmt = (v, d) => Number(v).toFixed(d);
    const head = new Function('fmt', code + '\nreturn forgeHeadline;')(fmt);
    const r = { burstDps: 1863, perType: { Heat: 5, Impact: 1 } };
    const both = head(r, { ttk: 18.04 }, { ttk: 6.2, seconds: 30, statusShare: 0.52 }, 'Heavy Gunner', 50, false).join(' · ');
    const never = head(r, { ttk: 18.04 }, { ttk: null, seconds: 30, statusShare: 0 }, 'Heavy Gunner', 50, false).join(' · ');
    const hits = head(r, { ttk: 4.25 }, null, 'Heavy Gunner', 50, false).join(' · ');
    return /Kills a level 50 Heavy Gunner in 6\.2 s with status effects and reloads \(18 s on hits alone\)/.test(both) &&
      /Takes over 30 s to kill a level 50 Heavy Gunner with status effects and reloads \(18 s on hits alone\)/.test(never) &&
      /Kills a level 50 Heavy Gunner in 4\.3 s on hits alone/.test(hits) && !/undefined|NaN|null/.test(both + never + hits);
  });

  // ---- The loadout count while a search filters the list ----
  T('walkthrough: the loadout picker\'s count says "N of 20" while a search leaves some out, and is drawn again with the list', () => {
    const lo = read('/js/hephaestus-loadout.js'), code = fnText(lo, 'forgeLoadoutCountText');
    if (!code) return false;
    const count = new Function(code + '\nreturn forgeLoadoutCountText;')();
    const at = lo.indexOf('const drawTiles = () => {'), draw = at < 0 ? '' : lo.slice(at, lo.indexOf('\n  };', at));
    return count(20, 20) === '20 loadouts' && count(1, 1) === '1 loadout' && count(3, 20) === '3 of 20 loadouts' && count(0, 20) === '0 of 20 loadouts' && count(0, 0) === '0 loadouts' &&
      count(NaN, 5) === '5 loadouts' && count(9, 5) === '5 loadouts' && /countBox\.textContent = forgeLoadoutCountText\(list\.length, all\.length\)/.test(draw);
  });

  // ---- Brysko's Deadman's Hand: two rows both named "Electricity Hit Damage" ----
  // The wiki's table (app/data/wiki/abilities.json) gives two different numbers with the same words (500-800 and
  // 1,000-1,750). The card tells rows of one name apart by their place, "(1 of 2)", "(2 of 2)"; the data is kept as read.
  T('walkthrough: an ability card tells two rows of the same name apart (1 of 2, 2 of 2), per part of the ability, and leaves single names alone', () => {
    const I = typeof PantheonInfo !== 'undefined' ? PantheonInfo : null;
    if (!I || typeof I.labelsApart !== 'function') return false;
    const rows = [{ label: 'Electricity Hit Damage', base: 500 }, { label: 'Electricity Status Chance', base: 125 }, { label: 'Electricity hit damage', base: 1000 }, { label: 'Range', base: 20 }, { label: '', base: 7 }, { label: 'Range', base: null }];
    const out = I.labelsApart(rows, null).map(r => r.label);
    const tabs = I.labelsApart([{ label: 'Damage', base: 1 }, { label: 'Damage', base: 2 }, { label: 'Damage', base: 3 }], ['A', 'B', 'B']).map(r => r.label);
    const src = (() => { const x = new XMLHttpRequest(); x.open('GET', '../../app/js/infocards.js', false); x.send(); return x.responseText || ''; })();
    const fn = src.slice(src.indexOf('function abilityInfo('), src.indexOf('function passiveGlyph('));
    return out[0] === 'Electricity Hit Damage (1 of 2)' && out[2] === 'Electricity hit damage (2 of 2)' && out[1] === 'Electricity Status Chance' && out[3] === 'Range' && out[4] === '' && out[5] === 'Range' &&
      tabs.join('|') === 'Damage|Damage (1 of 2)|Damage (2 of 2)' && rows[0].label === 'Electricity Hit Damage' && I.labelsApart(null).length === 0 &&
      (fn.match(/I\.labelsApart\(/g) || []).length === 2;
  });

  // ---- Pictures the helper has none of (a beast's claws, Lizzie, Yareli's board) asked for again on every view ----
  // A picture that failed is remembered for the page's life: a later view shows the kind's stand-in at once and asks
  // for it no more (the retries a busy moment needs are those of the first view only).
  T('walkthrough: a picture that failed is not asked for again on this page; the stand-in comes at once, and the next source is tried first', () => {
    if (typeof pictureChain !== 'function' || typeof pictureFailedKnown !== 'function') return false;
    const a = '/picture?id=%2FMade%2FUp%2FWalkClawsA', b = '/picture?id=%2FMade%2FUp%2FWalkClawsB';
    const box = el('div', {}), first = pictureChain([a], 's', 'Made-up claws', 'weapon');
    box.append(first);
    const asked = first.tagName === 'IMG' && first.getAttribute('src') === a;
    first.dispatchEvent(new Event('error'));
    const stood = box.firstChild && box.firstChild.classList.contains('pic-glyph') && pictureFailedKnown(a);
    const again = pictureChain([a], 's', 'Made-up claws', 'weapon');
    const next = pictureChain([a, b], 's', 'Made-up claws', 'weapon');
    return asked && stood && again.tagName === 'SPAN' && again.classList.contains('pic-glyph') && again.getAttribute('data-glyph') === 'weapon' &&
      next.tagName === 'IMG' && next.getAttribute('src') === b && !pictureFailedKnown(b) && pictureChain([], 's', '', 'item').tagName === 'SPAN';
  });

  // ---- The mod picker filtered by a search laid its cards two to a row ----
  // Its rows run in two lines that scroll sideways (cards placed down, then across), so three cards found made two
  // columns. While a search hides some cards, the found ones are laid out left to right and wrap.
  T('walkthrough: the slot picker lays the cards a search found out left to right, wrapping, and scrolls down when there are many', () => {
    const css = (() => { const x = new XMLHttpRequest(); x.open('GET', '../../app/css/pantheon.css', false); x.send(); return x.responseText || ''; })();
    const rule = (css.match(/\n\.sp-rows:has\(> \.sp-item\[hidden\]\) \{([^}]*)\}/) || [])[1] || '';
    return /display: flex/.test(rule) && /flex-wrap: wrap/.test(rule) && /overflow-y: auto/.test(rule) && /max-height:/.test(rule) && /overflow-x: hidden/.test(rule);
  });
})(window.PantheonTest);
