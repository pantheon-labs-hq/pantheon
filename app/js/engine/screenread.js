// Pantheon engine: the screen readers for relic rewards (H4) and rivens (H5), on the text lines Windows' own OCR
// found in a screenshot of the game window (plan 15, sections 3-4; wave G, 2026-12-18, the owner: "Cue up all the
// items you listed and do them in the most appropriate sequence."). Pure: no page, no file, no screen. The trainer
// (trainer/Pantheon.Trainer.psm1, Read-PantheonRelicRewards / Read-PantheonRiven) takes the screenshot, reads its
// lines with OCR and runs these functions in Windows' JavaScript engine (helper/PantheonJs.cs); the engine tests
// run them on made-up lines. Each reader does the plan's four steps: find, read, check against the game's own
// tables, and a confidence for every field, so a reading below its threshold is flagged rather than used.
//
// A line is { x, y, w, h, text } in the screenshot's pixels. Nothing is tied to one screen size: both readers find
// their text anywhere and measure from it (line heights, not pixels).
//
// Reads only item names, riven stats and numbers. Text that matches no game name (a player's name under a reward,
// chat) is dropped, never returned.
//
// This file runs in chakra.dll too: no `??`, no `?.`, no `{ ...object }`, no bare `globalThis`.
'use strict';

(function (global) {
  // ---------- shared ----------
  function letters(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function edit(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = [], cur = [];
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  // How alike two names are: 1 the same (case, spaces and signs aside), less for each letter OCR got wrong.
  function squeeze(s) { return letters(s).replace(/ /g, ''); }   // (OCR's spaces are not to be trusted)
  function likeness(a, b) {
    const x = squeeze(a), y = squeeze(b);
    if (!x || !y) return 0;
    return Math.max(0, 1 - edit(x, y) / Math.max(x.length, y.length));
  }
  // The edit distance when it is at most `max`, else max + 1 (2026-12-25: only the diagonal band that can still end
  // within `max` is worked out, and it stops at the first row with nothing left in it).
  function editWithin(a, b, max) {
    if (a === b) return 0;
    const m = a.length, n = b.length, over = max + 1;
    if (Math.abs(m - n) > max) return over;
    if (!m || !n) return Math.max(m, n);
    let prev = [], cur = [];
    for (let j = 0; j <= n; j++) prev[j] = j <= max ? j : over;
    for (let i = 1; i <= m; i++) {
      const lo = Math.max(1, i - max), hi = Math.min(n, i + max), c = a.charCodeAt(i - 1);
      let least = over;
      cur[lo - 1] = lo === 1 && i <= max ? i : over;
      for (let j = lo; j <= hi; j++) {
        let v = prev[j - 1] + (c === b.charCodeAt(j - 1) ? 0 : 1);
        if (prev[j] + 1 < v) v = prev[j] + 1;
        if (cur[j - 1] + 1 < v) v = cur[j - 1] + 1;
        if (v > over) v = over;
        cur[j] = v; if (v < least) least = v;
      }
      if (hi < n) cur[hi + 1] = over;
      if (least > max) return over;
      const t = prev; prev = cur; cur = t;
    }
    return Math.min(prev[n], over);
  }
  // Which letters and digits a squeezed name has, as bits: a name with more than 2 x max of them apart is over `max`.
  function bitsOf(x) { let b = 0; for (let i = 0; i < x.length; i++) { const c = x.charCodeAt(i); b |= 1 << (c >= 97 ? c - 97 : 26 + (c - 48) % 6); } return b; }
  function ones(v) { v = v - ((v >>> 1) & 0x55555555); v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }
  // A list of names made ready for many looks (2026-12-25: the vendor reader compares every line with all of the game's
  // 13,000 names; squeezing each name again at each look was most of a reading's time). closest() takes it as a list.
  function index(names) {
    const at = {}, byLength = [];
    for (let i = 0; i < names.length; i++) {
      const y = squeeze(names[i]);
      if (!y || at['$' + y] !== undefined) continue;   // the first of two names alike once squeezed, as before
      at['$' + y] = i;
      (byLength[y.length] = byLength[y.length] || []).push({ i: i, y: y, bits: bitsOf(y) });
    }
    return { indexed: true, names: names, at: at, byLength: byLength };
  }
  // The closest of a list of names, with its likeness; null below `min`. names: a list, or index(list). With an index
  // the answer also has `rival`: another name just as near or one letter further (null when none, or when the name is exact),
  // and `tie`: whether one is just as near.
  function closest(text, names, min) {
    const x = squeeze(text);
    if (!x) return null;
    min = min || 0;
    if (names && names.indexed) {
      const hit = names.at['$' + x];
      if (hit !== undefined && 1 >= min) return { name: names.names[hit], conf: 1, rival: null, tie: false };
      const bits = bitsOf(x);
      let best = null, bestL = 0, bestD = 0, near = [];
      for (let len = 1; len < names.byLength.length; len++) {
        const row = names.byLength[len], longest = Math.max(x.length, len);
        if (!row || Math.abs(x.length - len) > (1 - min) * longest) continue;
        const allow = Math.floor((1 - min) * longest + 1e-9);
        for (let k = 0; k < row.length; k++) {
          const e = row[k];
          if (ones(bits & ~e.bits) > allow || ones(e.bits & ~bits) > allow) continue;
          const d = editWithin(x, e.y, allow);
          if (d > allow) continue;
          const l = Math.max(0, 1 - d / longest);
          if (l < min || l <= 0) continue;
          near.push({ i: e.i, d: d });
          if (l > bestL || (l === bestL && best !== null && e.i < best)) { bestL = l; best = e.i; bestD = d; }
        }
      }
      if (best === null) return null;
      let rival = null;
      for (let k = 0; k < near.length; k++) if (near[k].i !== best && near[k].d <= bestD + 1) { rival = names.names[near[k].i]; break; }
      const tie = near.some(function (e) { return e.i !== best && e.d <= bestD; });
      return { name: names.names[best], conf: Math.round(bestL * 1000) / 1000, rival: rival, tie: tie };
    }
    let best = null, bestL = 0;
    for (let i = 0; i < names.length; i++) {
      // (A name whose length alone puts it below `min` is not compared: a busy screen has a hundred lines.)
      const y = squeeze(names[i]);
      if (!y) continue;
      const longest = Math.max(x.length, y.length);
      if (Math.abs(x.length - y.length) > (1 - min) * longest) continue;
      // Only a distance that would beat the best so far is worked out to its end.
      const allow = Math.floor((1 - Math.max(min, bestL)) * longest + 1e-9), d = editWithin(x, y, allow);
      if (d > allow) continue;
      const l = Math.max(0, 1 - d / longest);
      if (l > bestL) { bestL = l; best = names[i]; if (l === 1) break; }
    }
    return best && bestL >= min ? { name: best, conf: Math.round(bestL * 1000) / 1000 } : null;
  }
  // The lines as numbers and text; a line read twice the same at the same place (a second, closer look) kept once.
  function clean(lines) {
    const out = [];
    (lines || []).forEach(function (l) {
      if (!l || typeof l.text !== 'string' || !l.text.trim()) return;
      const c = { x: Number(l.x) || 0, y: Number(l.y) || 0, w: Number(l.w) || 0, h: Math.max(1, Number(l.h) || 1), text: String(l.text).trim() };
      const same = out.some(function (o) { return squeeze(o.text) === squeeze(c.text) && Math.abs(o.y - c.y) <= Math.max(o.h, c.h) / 2 && Math.abs(o.x - c.x) <= Math.max(o.h, c.h); });
      if (!same) out.push(c);
    });
    return out;
  }
  const round3 = function (n) { return Math.round(n * 1000) / 1000; };

  // ---------- H4: relic rewards ----------
  // The reward screen after a relic opens: up to four cards side by side, each named at its foot, a long name on two
  // lines ("NEKROS PRIME" over "BLUEPRINT"). ctx: { names: every reward a relic can give (DE's drop tables, e.g.
  // "Nekros Prime Blueprint"), relicRewards: the rewards of the relics in this mission when known (the game's log
  // names them), min: likeness to take a name (0.8) }. (2026-12-27) A name on three lines is read too, and a reading that
  // fits two names just as well is not taken: another look may tell them apart. One a letter from a second is unsure. Returns { reader: 'relic', found, rewards: [{ name, conf,
  // inRelics, x, y }] left to right, confidence, flags }.
  function relicRewards(lines, ctx) {
    ctx = ctx || {};
    const names = index(ctx.names || []), min = ctx.min || 0.8;
    const inMission = ctx.relicRewards && ctx.relicRewards.length ? ctx.relicRewards : null;
    const L = clean(lines);
    const flags = [];
    // Blocks: a line alone, and a line with the one or two under it when they sit in the same column (a wrapped name).
    const tries = [];
    const under = function (a, b) {
      const dy = b.y - a.y, dx = Math.abs((b.x + b.w / 2) - (a.x + a.w / 2));
      return dy > 0.5 * Math.min(a.h, b.h) && dy <= 1.9 * Math.max(a.h, b.h) && dx <= 1.5 * Math.max(a.h, b.h) + Math.max(a.w, b.w) / 2;
    };
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      tries.push({ text: a.text, x: a.x + a.w / 2, y: a.y, foot: a.y, h: a.h, parts: [i] });
      for (let j = 0; j < L.length; j++) {
        const b = L[j];
        if (j === i || !under(a, b)) continue;
        tries.push({ text: a.text + ' ' + b.text, x: a.x + a.w / 2, y: a.y, foot: b.y, h: a.h, parts: [i, j] });
        for (let k = 0; k < L.length; k++) {
          const c = L[k];
          if (k !== i && k !== j && c.y > b.y && under(b, c) && under({ x: a.x, w: a.w, h: a.h, y: b.y }, c))
            tries.push({ text: a.text + ' ' + b.text + ' ' + c.text, x: a.x + a.w / 2, y: a.y, foot: c.y, h: a.h, parts: [i, j, k] });
        }
      }
    }
    // Each try against the names; a count before the name ("2 X FORMA BLUEPRINT") is part of some names, so the
    // text is tried with and without it.
    const hits = [];
    for (let t = 0; t < tries.length; t++) {
      const tr = tries[t];
      const alt = tr.text.replace(/^\s*\d+\s*[xX]\s+/, '');
      let m = closest(tr.text, names, min), m2 = alt !== tr.text ? closest(alt, names, min) : null;
      if (m2 && (!m || m2.conf > m.conf)) m = m2;
      if (m && !m.tie) hits.push({ name: m.name, conf: m.rival ? Math.min(m.conf, 0.85) : m.conf, x: tr.x, y: tr.y, foot: tr.foot, h: tr.h, parts: tr.parts });
    }
    // One name per line: the surest reading of each line wins (two lines read as one name beat either alone).
    hits.sort(function (a, b) { return b.conf - a.conf || b.parts.length - a.parts.length; });
    const used = {}, picked = [];
    for (let k = 0; k < hits.length; k++) {
      const hh = hits[k];
      if (hh.parts.some(function (p) { return used[p]; })) continue;
      hh.parts.forEach(function (p) { used[p] = true; });
      picked.push(hh);
    }
    // The row: the names at about one height (first or last lines within two line heights of each other); the fullest row wins.
    let row = [];
    for (let k = 0; k < picked.length; k++) {
      const here = picked.filter(function (p) { return Math.min(Math.abs(p.y - picked[k].y), Math.abs(p.foot - picked[k].foot)) <= 2 * Math.max(p.h, picked[k].h); });
      if (here.length > row.length || (here.length === row.length && here.reduce(function (s, p) { return s + p.conf; }, 0) > row.reduce(function (s, p) { return s + p.conf; }, 0))) row = here;
    }
    row = row.sort(function (a, b) { return a.x - b.x; }).slice(0, 4);
    const rewards = row.map(function (p) {
      let conf = p.conf;
      const inR = inMission ? inMission.indexOf(p.name) >= 0 : null;
      if (inR === false) conf = Math.min(conf, 0.5);
      return { name: p.name, conf: round3(conf), inRelics: inR, x: Math.round(p.x), y: Math.round(p.y) };
    });
    if (!rewards.length) flags.push('no reward name found (the relic reward screen was not found)');
    rewards.forEach(function (r) { if (r.inRelics === false) flags.push(r.name + ' is not a reward of the relics in this mission'); });
    if (picked.length > row.length) flags.push((picked.length - row.length) + ' name(s) away from the row left out');
    const conf = rewards.length ? Math.min.apply(null, rewards.map(function (r) { return r.conf; })) : 0;
    // others: reward names seen besides these. The reward screen shows none; the choice of the next relic does.
    return { reader: 'relic', found: rewards.length > 0, rewards: rewards, others: picked.length - rewards.length, confidence: round3(conf), flags: flags };
  }

  // ---------- H5: rivens ----------
  // A riven mod card as the Mods screen shows it: the title (the weapon's name and the riven's own word, "Braton
  // Critacron"), two to four stat lines ("+120.5% Critical Chance", "x1.32 Damage to Grineer", "-45.2% Zoom", the
  // last a curse when there is one), and the Mastery Rank it needs. ctx: { types: { <riven type tail>: DE's
  // upgradeEntries for it }, weapons: [{ name, type }] (the riven type each weapon takes), rankMax (8) }.
  // Returns { reader: 'riven', found, weapon, weaponConf, type, word, nameOk, stats: [{ tag, label, shown, number (as on
  // the card: 120.5, -34.2, 1.32 for x1.32), value,
  // curse, locked (a spliced stat), conf, fits }], rank, ranks, rolls, mr, rerolls, veiled, confidence, flags }.
  // The checks: every stat is one this weapon's rivens can have; every value fits DE's formula (riven.js statRange)
  // at one rank for all stats together; the riven's word is made of its buffs' syllables, as the game names it.
  function labelOf(locTag) { return String(locTag || '').replace(/<[^>]+>/g, '').replace(/^\|(val|STAT1)\|%?s?\s*/, '').replace(/ \(x2 for [^)]+\)$/, '').trim(); }
  function kindOf(locTag) { const t = String(locTag || ''); return / Damage to /.test(t) ? 'faction' : /\|(val|STAT1)\|%/.test(t) ? 'percent' : 'flat'; }
  // The number at the start of a stat line, OCR's usual slips put right (O for 0, l or I for 1, a comma for a point).
  function statNumber(text) {
    // (2026-12-26, three pictures of cycling) A locked stat has a lock before its number, read as a character or two:
    // "6 +109% Blast". What stands before a sign and a number, or before "x1.48", is left out.
    const t = String(text).replace(/\s+/g, ' ').trim().replace(/^[^\s+\-\u2212\u2013]{1,2}\s?(?=[+\-\u2212\u2013]\s?\d)|^\S{1,2}\s(?=[xX\u00d7]\d)/, '');
    const m = /^([+\-\u2212\u2013]?)\s*([xX\u00d7]?)\s*([0-9OoIl|]+(?:[.,][0-9OoIl|]+)?)\s*(%?)\s*(.*)$/.exec(t);
    if (!m) return null;
    const digits = m[3].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(',', '.');
    if (!/\d/.test(m[3])) return null;   // ("Imperator" is no number: a real one has a digit OCR got right)
    const n = Number(digits);
    if (!isFinite(n)) return null;
    return { sign: /[\-\u2212\u2013]/.test(m[1]) ? -1 : 1, times: !!m[2], n: n, percent: m[4] === '%', rest: m[5].replace(/\(x2 for [^)]*\)?/i, '').trim() };
  }
  const L_TABLE = { '2/0': [0.99, 0], '2/1': [1.2375, -0.495], '3/0': [0.75, 0], '3/1': [0.9375, -0.75] };
  function range(base, rank, buffs, curses, isCurse) {
    const l = L_TABLE[buffs + '/' + curses];
    if (!l) return null;
    const k = Number(base) * 10 * (rank + 1) * 1.2 * (isCurse ? l[1] : l[0]);
    return [Math.min(k * 0.9, k * 1.1), Math.max(k * 0.9, k * 1.1), k];
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  // Every word the game could give a riven with these buffs (any order of their rolls).
  function wordsFor(buffEntries) {
    const out = [];
    const n = buffEntries.length;
    if (n < 2 || n > 3) return out;
    const orders = n === 2 ? [[0, 1], [1, 0]] : [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    orders.forEach(function (o) {
      const p = o.map(function (i) { return buffEntries[i]; });
      if (p.some(function (e) { return !e || !e.prefixTag; })) return;
      out.push(cap(p[0].prefixTag) + (n === 3 ? '-' + p[1].prefixTag : '') + (p[n - 1].suffixTag || ''));
    });
    return out;
  }

  // The label a stat line names. (2026-12-26) The sign of an element stands between the number and its name ("+96.2% (sign)
  // Toxin") and can be read as a letter or two: the line is tried without them too.
  function statLabel(rest, labels) {
    const m = closest(rest, labels, 0.72), short = /^\S{1,2}\s+(\S.*)$/.exec(rest), m2 = short ? closest(short[1], labels, 0.72) : null;
    return m2 && (!m || m2.conf > m.conf) ? m2 : m;
  }
  function riven(lines, ctx) {
    ctx = ctx || {};
    const types = ctx.types || {}, weapons = ctx.weapons || [], rankMax = ctx.rankMax == null ? 8 : ctx.rankMax;
    const splicedTags = (global.PantheonRiven && global.PantheonRiven.SPLICED_TAGS) || [];
    const L = clean(lines);
    const flags = [];
    const out = { reader: 'riven', found: false, weapon: '', weaponConf: 0, type: '', word: '', nameOk: null, stats: [], rank: null, ranks: [], rolls: [], mr: null, rerolls: null, veiled: false, confidence: 0, flags: flags };
    const all = L.map(function (l) { return l.text; }).join(' ');
    if (/\bveiled\b|riven mod\b.*\b(complete|challenge)\b|\bunveil/i.test(all) && !/[+\-]\s*\d/.test(all)) { out.veiled = true; flags.push('a veiled riven: its stats show once its challenge is done'); return out; }

    // Every stat label a riven can have, with where it comes from.
    const labels = [];
    Object.keys(types).forEach(function (ty) { (types[ty] || []).forEach(function (e) {
      const v = e.upgradeValues && e.upgradeValues[0];
      if (v && v.locTag) labels.push({ type: ty, e: e, label: labelOf(v.locTag), kind: kindOf(v.locTag), base: Number(v.value) });
    }); });
    const labelNames = [];
    labels.forEach(function (x) { if (labelNames.indexOf(x.label) < 0) labelNames.push(x.label); });

    // Read: the stat lines (a number, then a label; a label that wrapped takes the line under it).
    const stats = [], usedLine = {};
    for (let i = 0; i < L.length; i++) {
      const s = statNumber(L[i].text);
      if (!s || !s.rest) continue;
      let m = statLabel(s.rest, labelNames), joined = false;
      const below = L.filter(function (b, j) { return j !== i && !statNumber(b.text) && b.y > L[i].y && b.y - L[i].y <= 1.9 * Math.max(b.h, L[i].h) && Math.abs(b.x - L[i].x) <= 6 * L[i].h; })[0];
      if (below) { const m2 = closest(s.rest + ' ' + below.text, labelNames, 0.72); if (m2 && (!m || m2.conf > m.conf)) { m = m2; joined = true; } }
      if (!m) continue;
      usedLine[i] = true; if (joined) usedLine[L.indexOf(below)] = true;
      stats.push({ label: m.name, conf: m.conf, sign: s.sign, times: s.times, n: s.n, percent: s.percent, y: L[i].y, x: L[i].x, h: L[i].h, text: L[i].text });
    }
    stats.sort(function (a, b) { return a.y - b.y; });
    // One stat per line of the card: readings of one line (whole picture, closer look) vote; the reading most of them
    // agree on wins, then the surest. Readings that disagree are said.
    const voted = [];
    stats.forEach(function (st) {
      const g = voted.filter(function (v) { return Math.abs(v[0].y - st.y) <= 0.6 * Math.max(v[0].h, st.h); })[0];
      if (g) g.push(st); else voted.push([st]);
    });
    stats.length = 0;
    voted.forEach(function (g) {
      const key = function (q) { return q.label + '|' + q.sign + '|' + q.n; };
      const count = {}; g.forEach(function (q) { count[key(q)] = (count[key(q)] || 0) + 1; });
      g.sort(function (a, b) { return count[key(b)] - count[key(a)] || b.conf - a.conf; });
      if (Object.keys(count).length > 1) flags.push('two readings of the line "' + g[0].text + '" differ');
      stats.push(g[0]);
    });
    if (!stats.length) { flags.push('no riven stat line found (the riven card was not found)'); return out; }
    if (stats.length > 4) { flags.push('more than four stat lines: only the first four kept'); stats.length = 4; }

    // The weapon: the line above the stats whose start is a weapon's name; the rest of it is the riven's word.
    const top = stats[0];
    let best = null;
    // The line under a title's line, above the stats: a long word goes on there ("Opticor Fraga-" and "ampiada").
    const goesOn = function (l) {
      const u = L.filter(function (b, j) { return !usedLine[j] && b.y - l.y > 0.5 * l.h && b.y < top.y - 0.5 * b.h && b.y - l.y <= 1.9 * Math.max(b.h, l.h) && Math.abs(b.x + b.w / 2 - l.x - l.w / 2) <= 5 * l.h && !statNumber(b.text); })[0];
      return u ? u.text.trim() : '';
    };
    L.forEach(function (l, i) {
      if (usedLine[i] || l.y >= top.y || statNumber(l.text)) return;
      const words = l.text.split(/\s+/);
      for (let k = words.length - 1; k >= 1; k--) {
        const head = words.slice(0, k).join(' ');
        const m = closest(head, weapons.map(function (w) { return w.name; }), 0.75);
        if (m && (!best || m.conf > best.conf || (m.conf === best.conf && l.y > best.y))) best = { name: m.name, conf: m.conf, word: words.slice(k).join(' ') + goesOn(l), y: l.y };
      }
      // A word on the line under a long weapon name.
      const whole = closest(l.text, weapons.map(function (w) { return w.name; }), 0.8);
      if (whole && (!best || whole.conf > best.conf)) {
        const under = L.filter(function (b, j) { return !usedLine[j] && b.y > l.y && b.y < top.y && b.y - l.y <= 1.9 * Math.max(b.h, l.h) && !statNumber(b.text); })[0];
        best = { name: whole.name, conf: whole.conf, word: under ? under.text.trim() : '', y: l.y };
      }
    });
    // The space between the weapon and the Riven's word was not read ("OpticorFraga-").
    if (!best) L.forEach(function (l, i) {
      if (usedLine[i] || l.y >= top.y || statNumber(l.text)) return;
      const t = l.text.replace(/\s+/g, '');
      weapons.forEach(function (w) {
        const n = w.name.replace(/\s+/g, '');
        if (n.length < 4 || t.length < n.length + 4 || t.slice(0, n.length).toLowerCase() !== n.toLowerCase() || (best && best.name.length >= w.name.length)) return;
        best = { name: w.name, conf: 0.95, word: t.slice(n.length) + goesOn(l), y: l.y };
      });
    });
    let type = '';
    if (best) {
      const w = weapons.filter(function (x) { return x.name === best.name; })[0];
      out.weapon = best.name; out.weaponConf = best.conf; out.word = best.word; type = w ? w.type : '';
    } else flags.push('no weapon name found above the stats');
    // Without a weapon: the riven type whose stats hold every label read (a Kitgun's has the pistols' stats and a Zaw's the
    // melee weapons', so those two kinds decide nothing here).
    if (!type) {
      const fits = Object.keys(types).filter(function (ty) { return !/^LotusModular/.test(ty) && stats.every(function (s) { return labels.some(function (x) { return x.type === ty && x.label === s.label; }); }); });
      if (fits.length === 1) type = fits[0];
    }
    out.type = type;

    // Check: each stat against this type's entries; buffs and curse from the value's sign against DE's base.
    const read = stats.map(function (s) {
      const x = labels.filter(function (q) { return q.label === s.label && (!type || q.type === type); })[0];
      if (!x) return { s: s, x: null };
      let value;
      if (x.kind === 'faction') value = s.n - 1;
      else value = s.sign * (x.kind === 'percent' ? s.n / 100 : s.n);
      const curse = (value < 0) !== (x.base < 0);
      // (2026-12-18, the owner: "If a stat is spliced (like blast) it is locked by default.") A spliced stat (one only a
      // Riven Splicer gives, riven.js SPLICED_TAGS) is read locked. Its number is taken as the card shows it: it follows
      // the same formula as the others, from the spliced trait's own base (checked on a spliced Riven in the game, 2026-12-18).
      return { s: s, x: x, value: value, curse: curse, spliced: !curse && splicedTags.indexOf(x.e.tag) >= 0 };
    });
    const known = read.filter(function (r) { return r.x; });
    // (2026-12-26) OCR can lose a short minus. The last line, with no sign read at all, is taken as the curse when the
    // values fit no rank as buffs and do fit one that way.
    const last = known[known.length - 1];
    if (last && known.length >= 3 && last.value > 0 && last.x.kind !== 'faction' && !known.some(function (r) { return r.curse; }) && !/^\s*[+\-\u2212\u2013]/.test(last.s.text)) {
      const n = known.length, anyRank = function (curse) {
        for (let k = 0; k <= rankMax; k++) if (known.every(function (r) {
          const c = curse && r === last, g = range(r.x.base, k, curse ? n - 1 : n, curse ? 1 : 0, c), v = c ? -r.value : r.value;
          return !!g && v >= g[0] - Math.abs(g[2]) * 0.004 && v <= g[1] + Math.abs(g[2]) * 0.004;
        })) return true;
        return false;
      };
      if (last.x.base > 0 && !anyRank(false) && anyRank(true)) { last.value = -last.value; last.curse = true; last.spliced = false; last.s.sign = -1; flags.push('the minus before "' + last.s.label + '" was not read; its value only fits a curse'); }
    }
    read.filter(function (r) { return !r.x; }).forEach(function (r) { flags.push('"' + r.s.label + '" is not a stat this weapon\'s rivens have'); });
    const curses = known.filter(function (r) { return r.curse; }).length, buffs = known.length - curses;
    if (curses > 1) flags.push('more than one curse read');
    if (buffs < 2 || buffs > 3) flags.push(buffs + ' buff(s) read: a riven has two or three');
    // The ranks at which every value fits (the card does not show the rank).
    const tol = function (r) { return r.x.kind === 'percent' ? 0.0006 : r.x.kind === 'faction' ? 0.006 : 0.06; };
    const fitsAt = function (r, k) { const g = range(r.x.base, k, buffs, curses, r.curse); return !!g && r.value >= g[0] - tol(r) - Math.abs(g[2]) * 0.003 && r.value <= g[1] + tol(r) + Math.abs(g[2]) * 0.003; };
    const ranks = [];
    if (known.length && L_TABLE[buffs + '/' + curses]) for (let k = 0; k <= rankMax; k++) if (known.every(function (r) { return fitsAt(r, k); })) ranks.push(k);
    const rank = ranks.length ? ranks[ranks.length - 1] : null;
    if (known.length && !ranks.length) flags.push('the values fit no rank together (a number read wrong?)');
    out.ranks = ranks; out.rank = rank;
    out.stats = read.map(function (r) {
      const fits = r.x && rank != null ? fitsAt(r, rank) : false;
      let conf = r.s.conf;
      if (!r.x) conf = Math.min(conf, 0.3); else if (!fits) conf = Math.min(conf, 0.5);
      return { tag: r.x ? r.x.e.tag : '', label: r.s.label, shown: r.s.text, number: r.s.times ? r.s.n : r.s.sign * r.s.n, value: r.x ? round3(r.value) : null, curse: r.x ? r.curse : false, locked: !!r.spliced, conf: round3(conf), fits: fits };
    });
    // (2026-12-26, the Riven check) Where each value stands between the least and the most this Riven could have had, as
    // the card writes them: roll 0 to 1 (for a curse 1 is the biggest curse), least and most at the rank taken.
    out.stats.forEach(function (st, i) {
      const r = read[i], g = r.x && rank != null ? range(r.x.base, rank, buffs, curses, r.curse) : null;
      st.kind = r.x ? r.x.kind : ''; st.roll = null; st.least = null; st.most = null;
      if (!g || !st.fits) return;
      const card = function (v) { return r.x.kind === 'faction' ? Math.round((1 + v) * 100) / 100 : Math.round((r.x.kind === 'percent' ? v * 100 : v) * 10) / 10; };
      st.roll = Math.max(0, Math.min(1, round3((r.value / g[2] - 0.9) / 0.2)));
      st.least = card(g[2] * 0.9); st.most = card(g[2] * 1.1);
    });
    out.rolls = rank == null ? [] : known.map(function (r) { const g = range(r.x.base, rank, buffs, curses, r.curse); return Math.max(0, Math.min(1, round3((r.value / g[2] - 0.9) / 0.2))); });
    // The riven's word against its buffs' syllables.
    if (out.word) {
      const cand = wordsFor(known.filter(function (r) { return !r.curse; }).map(function (r) { return r.x.e; }));
      const m = cand.length ? closest(out.word, cand, 0.75) : null;
      out.nameOk = !!m;
      if (m) out.word = m.name; else if (cand.length) flags.push('the riven\'s word "' + out.word + '" is not made of its buffs\' syllables');
    }
    // Mastery Rank and rerolls, when written.
    // (OCR's slips in a short number: O for 0, I or l for 1, Z for 2, S for 5, B for 8; spaces between its digits.)
    const digitsOf = function (t) { return Number(String(t).replace(/\s+/g, '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[Zz]/g, '2').replace(/[Ss]/g, '5').replace(/B/g, '8')); };
    L.some(function (l) {
      const m = /^\W*(?:M\s*R|Mastery(?:\s*Rank)?)\s*[:.]?\s*([0-9OoIlZzSB|](?:\s?[0-9OoIlZzSB|])?)\b/i.exec(l.text);
      if (!m) return false;
      const v = digitsOf(m[1]); if (v >= 8 && v <= 16) { out.mr = v; return true; } return false;
    });
    if (out.mr == null) { const mr = /\b(?:MR|Mastery Rank|Mastery)\s*:?\s*([0-9OoIl]{1,2})\b/i.exec(all); if (mr) { const v = digitsOf(mr[1]); if (v >= 8 && v <= 16) out.mr = v; } }
    const rr = /\b(?:re-?rolls?|rolls?|cycles?|rolled)\s*:?\s*([0-9OoIlZzSB|]{1,4})\b/i.exec(all);
    if (rr && isFinite(digitsOf(rr[1]))) out.rerolls = digitsOf(rr[1]);

    out.found = known.length >= 2;
    let conf = out.stats.length ? Math.min.apply(null, out.stats.map(function (s) { return s.conf; })) : 0;
    if (out.weapon) conf = Math.min(conf, out.weaponConf); else conf = Math.min(conf, 0.6);
    if (out.nameOk === false) conf = Math.min(conf, 0.6);
    if (out.nameOk === true && conf < 1) conf = Math.min(1, conf + 0.05);
    out.confidence = round3(conf);
    return out;
  }

  // ---------- the Riven check (2026-12-26) ----------
  // Every Riven card on one picture, left to right: { cards: [{ ok, box: { x, y, w, h }, lineH, read (what riven()
  // gives) }] }. riven() takes the lines of one card (readings at one height vote for one line), so two cards beside each
  // other are told apart here first: a card's lines are centred, so stat lines whose centres stand within five line
  // heights are one card, and every other line within a card's width of that centre goes with it.
  // ok: the card can be told as a Riven's. Two stats a Riven can have also stand on ordinary mods, so it must name a
  // weapon and have the Riven's word made of its buffs, or values that fit DE's formula at one rank. Without ok, box
  // says where a closer look is worth it.
  // After a cycle the game shows both cards, the old rolls always left of the new ones: the picked one large in the
  // middle, the other smaller and faded beside it (three pictures of cycling, 2026-12-26).
  function rivens(lines, ctx) {
    ctx = ctx || {};
    const L = clean(lines), types = ctx.types || {}, labels = [];
    Object.keys(types).forEach(function (ty) { (types[ty] || []).forEach(function (e) {
      const v = e.upgradeValues && e.upgradeValues[0], n = v && v.locTag ? labelOf(v.locTag) : '';
      if (n && labels.indexOf(n) < 0) labels.push(n);
    }); });
    const mid = function (l) { return l.x + l.w / 2; };
    const groups = [];
    L.forEach(function (l) {
      const s = statNumber(l.text);
      if (!s || !s.rest) return;
      // (a label may go on in the line below: "x1.45 Damage to" and "Grineer")
      if (!statLabel(s.rest, labels) && !L.some(function (b) { return b.y > l.y && b.y - l.y <= 1.9 * Math.max(b.h, l.h) && Math.abs(mid(b) - mid(l)) <= 5 * l.h && !statNumber(b.text) && closest(s.rest + ' ' + b.text, labels, 0.72); })) return;
      const g = groups.filter(function (q) { return Math.abs(q.x - mid(l)) <= 5 * Math.max(q.h, l.h); })[0];
      if (!g) { groups.push({ x: mid(l), h: l.h, n: 1, top: l.y, bottom: l.y + l.h }); return; }
      g.x = (g.x * g.n + mid(l)) / (g.n + 1); g.n++; g.h = Math.max(g.h, l.h); g.top = Math.min(g.top, l.y); g.bottom = Math.max(g.bottom, l.y + l.h);
    });
    const cards = groups.sort(function (a, b) { return a.x - b.x; }).filter(function (g) { return g.n >= 2; }).map(function (g) {
      const near = L.filter(function (l) {
        if (Math.abs(mid(l) - g.x) > 9 * g.h || l.y < g.top - 9 * g.h || l.y > g.bottom + 9 * g.h) return false;
        return !groups.some(function (o) { return o !== g && Math.abs(mid(l) - o.x) < Math.abs(mid(l) - g.x); });
      });
      const r = riven(near, ctx);
      const w = Math.max.apply(null, near.map(function (l) { return 2 * Math.abs(l.x + l.w / 2 - g.x) + l.w; }).concat([18 * g.h]));
      const h0 = g.top - 7 * g.h, h1 = g.bottom + 4 * g.h;
      return { ok: r.found && !!r.weapon && (r.nameOk === true || r.ranks.length > 0) && r.stats.length <= 4,
        box: { x: Math.max(0, Math.round(g.x - w / 2 - g.h)), y: Math.max(0, Math.round(h0)), w: Math.round(w + 2 * g.h), h: Math.round(h1 - Math.max(0, h0)) }, lineH: g.h, read: r };
    });
    return { cards: cards };
  }

  // ---------- the data each reader checks against ----------
  // Relic reward names from the drop tables (Drops.json's `relics`: { tier, relicName, rewards: [{ itemName }] }), and
  // the rewards of named relics ("Axi A1"), for narrowing to the relics a mission's log names.
  function relicNames(relics) {
    const seen = {}, out = [];
    (relics || []).forEach(function (r) { (r.rewards || []).forEach(function (w) { const n = String(w.itemName || ''); if (n && !seen[n]) { seen[n] = true; out.push(n); } }); });
    return out.sort();
  }
  function rewardsOf(relics, relicFullNames) {
    const want = {}; (relicFullNames || []).forEach(function (n) { want[letters(n).replace(/ relic$/, '')] = true; });
    const seen = {}, out = [];
    (relics || []).forEach(function (r) {
      if (!want[letters(r.tier + ' ' + r.relicName)]) return;
      (r.rewards || []).forEach(function (w) { const n = String(w.itemName || ''); if (n && !seen[n]) { seen[n] = true; out.push(n); } });
    });
    return out;
  }

  // The riven type a weapon from DE's ExportWeapons takes (as weapon.js weaponClass and riven.js typeFor: shotguns told
  // by their path); '' for what takes no riven (a Kitgun's grips and loaders, a Zaw's grips and links, Amps).
  // (2026-12-27) A Kitgun's Riven names its chamber ("Catchmoon"), a Zaw's its strike ("Plague Kripath"): two kinds of
  // their own, with the numbers of the pistol and the melee kind. A robotic companion's weapon has the kind of Riven of the
  // weapon it is, told by its path as weapon.js weaponClass tells it (DE lists no kind of its own for them).
  function rivenTypeOf(w, wikiClass) {
    const p = String(w.uniqueName || ''), c = w.productCategory;
    if (/\/(SolarisUnited\/.*\/Barrel|InfKitGun\/Barrels)\//.test(p)) return 'LotusModularPistolRandomModRare';
    if (/\/Ostron\/Melee\/.*\/Tips?\//.test(p)) return 'LotusModularMeleeRandomModRare';
    if (/\/(Modular|Ostron\/Melee|SolarisUnited|InfKitGun)\//i.test(p) && !/Prime/.test(p)) return '';
    if (c === 'SentinelWeapons') return /Glaive|MeleeWeapon/i.test(p) ? 'PlayerMeleeWeaponRandomModRare' : /Pistol/i.test(p) ? 'LotusPistolRandomModRare' : /Shotgun/i.test(p) ? 'LotusShotgunRandomModRare' : 'LotusRifleRandomModRare';
    if (c === 'Melee') return 'PlayerMeleeWeaponRandomModRare';
    if (c === 'Pistols') return 'LotusPistolRandomModRare';
    if (c === 'SpaceGuns') return 'LotusArchgunRandomModRare';
    if (c === 'LongGuns') return (wikiClass ? wikiClass === 'Shotgun' : /Shotgun/i.test(p)) ? 'LotusShotgunRandomModRare' : 'LotusRifleRandomModRare';
    return '';
  }
  // The trimmed tables both readers check against, from DE's raw files (strings, as downloaded): kept once per game
  // build by the trainer. { relics: [{ tier, relicName, rewards: [names] }], names, types: { tail: entries },
  // weapons: [{ name, type }] }. classTexts: the wiki's weapon tables (app/data/wiki/weapon-slots.json,
  // weapon-extras.json), whose "class" tells a shotgun from a rifle where the path does not (Tigris Prime, Kuva Hek).
  function prepare(dropsText, upgradesText, weaponsText, classTexts) {
    const drops = JSON.parse(dropsText || '{}'), riv = prepareRivens(upgradesText, weaponsText, classTexts);
    const relics = (drops.relics || []).filter(function (r) { return !r.state || r.state === 'Intact'; })
      .map(function (r) { return { tier: r.tier, relicName: r.relicName, rewards: (r.rewards || []).map(function (w) { return { itemName: w.itemName }; }) }; });
    return { relics: relics, names: relicNames(relics), types: riv.types, weapons: riv.weapons };
  }
  // (2026-12-26) The Riven's part alone: { types, weapons }, all the Riven check needs.
  function prepareRivens(upgradesText, weaponsText, classTexts) {
    const cls = {};
    (classTexts || []).forEach(function (t) {
      let j = null; try { j = JSON.parse(t || '{}'); } catch (e) { j = null; }
      const rows = j && (j.data || j);
      if (rows && typeof rows === 'object') Object.keys(rows).forEach(function (id) { const r = rows[id]; if (r && typeof r.class === 'string' && !cls[id]) cls[id] = r.class; });
    });
    const ups = JSON.parse(upgradesText || '{}'), wps = JSON.parse(weaponsText || '{}');
    const types = {};
    (ups.ExportUpgrades || []).forEach(function (u) {
      if (!/\/Randomized\/Lotus(Rifle|Shotgun|Pistol|Archgun|ModularPistol|ModularMelee)RandomModRare$|\/Randomized\/PlayerMeleeWeaponRandomModRare$/.test(u.uniqueName || '')) return;
      types[u.uniqueName.split('/').pop()] = (u.upgradeEntries || []).map(function (e) { return { tag: e.tag, prefixTag: e.prefixTag, suffixTag: e.suffixTag, upgradeValues: [{ value: e.upgradeValues[0].value, locTag: e.upgradeValues[0].locTag }] }; });
    });
    const seen = {}, weapons = [];
    (wps.ExportWeapons || []).forEach(function (w) {
      const t = rivenTypeOf(w, cls[w.uniqueName]), n = String(w.name || '');
      if (!t || !n || n.charAt(0) === '<' || seen[n]) return;
      seen[n] = true; weapons.push({ name: n, type: t });
    });
    return { types: types, weapons: weapons };
  }

  // (2026-12-18, the relic screen overlay) The tables the reward screen needs, and no more: every relic reward's name
  // and its Ducats (primeSellingPrice in DE's ExportResources for a part, ExportRecipes for a main blueprint, named
  // after what it builds, from nameTexts: ExportWeapons, ExportWarframes, ExportSentinels; the drop tables write a part
  // as "<item> Blueprint" where the export names the part "<item>"). About 35 KB.
  function prepareRelics(dropsText, resourcesText, recipesText, nameTexts) {
    const drops = JSON.parse(dropsText || '{}');
    const relics = (drops.relics || []).filter(function (r) { return !r.state || r.state === 'Intact'; })
      .map(function (r) { return { rewards: (r.rewards || []).map(function (w) { return { itemName: w.itemName }; }) }; });
    const names = relicNames(relics);
    const sell = {}, nameOf = {};
    const parse = function (t) { try { return JSON.parse(t || '{}'); } catch (e) { return {}; } };
    (nameTexts || []).forEach(function (t) {
      const j = parse(t);
      Object.keys(j).forEach(function (k) { if (Array.isArray(j[k])) j[k].forEach(function (r) { if (r && r.uniqueName && r.name) nameOf[r.uniqueName] = String(r.name); }); });
    });
    const put = function (n, v) { const k = String(n).toLowerCase(); if (Number(v) > 0 && !(k in sell)) sell[k] = Number(v); };
    (parse(resourcesText).ExportResources || []).forEach(function (r) { if (r && r.name) put(r.name, r.primeSellingPrice); });
    (parse(recipesText).ExportRecipes || []).forEach(function (r) { if (r && nameOf[r.resultType]) put(nameOf[r.resultType] + ' Blueprint', r.primeSellingPrice); });
    const ducats = {};
    names.forEach(function (n) {
      const k = n.toLowerCase(), v = k in sell ? sell[k] : (/ blueprint$/.test(k) && k.replace(/ blueprint$/, '') in sell ? sell[k.replace(/ blueprint$/, '')] : null);
      if (v != null) ducats[n] = v;
    });
    return { names: names, ducats: ducats };
  }

  // (2026-12-18, the owner: relic rewards "as an OVERLAY beside the reward screen: each reward's ducats and platinum ...
  // and a suggested pick") The rewards read, each with its Ducats and its platinum (yesterday's average on the trading
  // site, from Seshat's daily Prime price list; prices: { "<name in lower case>": { median, volume } }, keys as that
  // list writes them, a part with or without " blueprint"), and the pick: the most platinum; when no reward has a
  // price, the most Ducats; none when neither is known. A reward nobody trades (Forma) has no price.
  // Returns { rows: [{ name, ducats, plat, volume, conf }], pick (index or -1), why ('platinum' | 'ducats' | '') }.
  function relicAdvice(rewards, info) {
    const d = (info && info.ducats) || {}, pr = (info && info.prices) || {};
    const priceOf = function (n) {
      const k = String(n || '').toLowerCase(), other = / blueprint$/.test(k) ? k.replace(/ blueprint$/, '') : k + ' blueprint';
      const p = Object.prototype.hasOwnProperty.call(pr, k) ? pr[k] : Object.prototype.hasOwnProperty.call(pr, other) ? pr[other] : null;
      return p && Number(p.median) > 0 ? { plat: Math.round(Number(p.median) * 10) / 10, volume: Number(p.volume) || 0 } : null;
    };
    const rows = (rewards || []).map(function (w) {
      const p = priceOf(w.name);
      return { name: w.name, ducats: Object.prototype.hasOwnProperty.call(d, w.name) ? d[w.name] : null, plat: p ? p.plat : null, volume: p ? p.volume : null, conf: w.conf };
    });
    let pick = -1, why = '';
    const best = function (f) { let b = -1; rows.forEach(function (r, i) { if (r[f] != null && (b < 0 || r[f] > rows[b][f] || (r[f] === rows[b][f] && (r.ducats || 0) > (rows[b].ducats || 0)))) b = i; }); return b; };
    if (rows.some(function (r) { return r.plat != null; })) { pick = best('plat'); why = 'platinum'; }
    else if (rows.some(function (r) { return r.ducats != null; })) { pick = best('ducats'); why = 'ducats'; }
    return { rows: rows, pick: pick, why: why };
  }

  const api = { rivens: rivens, prepareRivens: prepareRivens, prepareRelics: prepareRelics, relicAdvice: relicAdvice, prepare: prepare, rivenTypeOf: rivenTypeOf, likeness: likeness, closest: closest, index: index, relicRewards: relicRewards, riven: riven, statNumber: statNumber, wordsFor: wordsFor, relicNames: relicNames, rewardsOf: rewardsOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonScreenRead = api;
})(typeof window !== 'undefined' ? window : this);
