// Pantheon engine: the guard (roadmap A1, "Prometheus"; plan 27 item 4, session s50). Pure functions.
// The steps the game cannot undo, what each uses up, and the checks the pages ask before they suggest one.
// Facts: codex 13.2 (subsuming uses up a built, non-Prime, non-Umbra Warframe, takes about 23 hours, once a
// Warframe), 14.2 (Valence Fusion uses up the other weapon), 12.7 (shard fusion), and the list the owner accepted in
// 07-feature-ideas.md A1 (Focus, Helminth feeding, taking out shards, Intrinsics).
'use strict';

(function (global) {
  const STEPS = {
    subsume: { name: 'Subsuming a Warframe', loses: 'Subsuming uses up the Warframe: a built one that is not a Prime or Umbra. It takes about 23 hours, and each Warframe can be subsumed once.' },
    valenceFusion: { name: 'Valence Fusion', loses: 'Valence Fusion uses up the other weapon, with everything on it.' },
    shardFusion: { name: 'Fusing Archon shards', loses: 'Fusing Archon shards cannot be undone: the shards you fuse are gone.' },
    shardRemove: { name: 'Taking out an Archon shard', loses: 'Taking an Archon shard out of a Warframe costs some of the Helminth\'s secretions.' },
    focus: { name: 'Spending Focus', loses: 'Focus spent on a way is not given back.' },
    helminthFeed: { name: 'Feeding the Helminth', loses: 'What you feed the Helminth is not given back.' },
    intrinsics: { name: 'Spending Intrinsics', loses: 'Intrinsics points cannot be moved once they are spent.' }
  };
  function step(id) { return STEPS[id] || null; }

  // A build wants a Helminth ability that comes from another Warframe. What does getting it cost this player?
  //   o.ability, o.frame: the ability and the Warframe it comes from ('Helminth' for the Helminth's own).
  //   o.subsumed: the names of the Warframes already subsumed; o.owned: [{ name, builds }] the Warframes held
  //   (builds: how many configs have mods on them); no o.owned at all: no account is loaded.
  // Returns { needed, level: 'none' | 'info' | 'warn', text }.
  // The built-in keep-rule: when the Warframe to use up is the only one of its kind you hold (no Prime of it either)
  // and it carries a build, the text says so first.
  function subsumeCheck(o) {
    const frame = String((o && o.frame) || ''), ability = String((o && o.ability) || '');
    if (!frame || frame === 'Helminth') return { needed: false, level: 'none', text: '' };
    const plain = n => PantheonCodex.frameBaseOf(n);
    if (((o && o.subsumed) || []).some(n => plain(n) === frame)) return { needed: false, level: 'none', text: frame + ' is already subsumed: ' + ability + ' is ready to put on.' };
    const lose = STEPS.subsume.loses;
    // A keep-rule of the player's own (Settings: the owner, 2026-11-27, "allow user configuration"): a warning whatever else holds.
    if (keepHit(frame, o && o.keep)) return { needed: true, level: 'warn', text: 'You marked ' + frame + ' as one to keep. ' + ability + ' comes from subsuming it. ' + lose };
    if (!o || !Array.isArray(o.owned)) return { needed: true, level: 'info', text: ability + ' comes from ' + frame + '. ' + lose };
    const base = o.owned.filter(a => a && a.name === frame), variant = o.owned.some(a => a && a.name !== frame && plain(a.name) === frame);
    if (!base.length) return { needed: true, level: 'info', text: ability + ' comes from ' + frame + ', which you would have to build first (the plain ' + frame + ', not a Prime). ' + lose };
    const withBuild = base.some(a => Number(a.builds) > 0);
    // Forma on the copy that would go (wave G follow-up): owned entries may carry forma (how many it has).
    const forma = base.map(a => Math.max(0, Number(a.forma) || 0)), bare = forma.filter(n => !n).length;
    const formaWords = base.length === 1 ? (forma[0] ? ' It carries ' + forma[0] + ' Forma, lost with it.' : '')
      : !forma.some(Boolean) ? '' : bare ? ' Of yours, subsume the one with no Forma.' : ' Mind that each of yours carries Forma (the fewest: ' + Math.min(...forma) + '), lost with whichever you subsume.';
    const formaWarn = forma.some(Boolean) && !bare;
    if (base.length === 1 && !variant && withBuild) return { needed: true, level: 'warn', text: 'Keep in mind: ' + frame + ' is the only one you have and it carries a build. ' + ability + ' comes from subsuming it. ' + lose + formaWords };
    if (base.length === 1 && !variant) return { needed: true, level: 'warn', text: ability + ' comes from subsuming ' + frame + ', the only one you have. ' + lose + formaWords };
    return { needed: true, level: formaWarn ? 'warn' : 'info', text: ability + ' comes from subsuming ' + frame + (variant ? ' (you also have its Prime or Umbra, which stays)' : ' (you have ' + base.length + ')') + '. ' + lose + formaWords };
  }

  // Which Warframes the saved builds would subsume (wave G follow-up): { frame name: [build names] }. builds: the
  // saved shapes, whose helminth (and each brother's in extras) is { ability }; table: [{ name, frame }] as
  // PantheonAbilities.helminth gives it; subsumed: the Warframes already subsumed. The Helminth's own abilities and
  // a Warframe already subsumed are left out.
  function subsumeWanted(builds, table, subsumed) {
    const out = {}, plain = n => PantheonCodex.frameBaseOf(n);
    const done = new Set((subsumed || []).map(plain)), from = new Map();
    for (const a of table || []) if (a && a.name && a.frame) from.set(String(a.name).toLowerCase(), String(a.frame));
    const take = (h, name) => {
      const frame = h && h.ability ? from.get(String(h.ability).toLowerCase()) : null;
      if (!frame || frame === 'Helminth' || done.has(frame)) return;
      (out[frame] = out[frame] || []); if (out[frame].indexOf(name) < 0) out[frame].push(name);
    };
    for (const b of builds || []) {
      if (!b || typeof b !== 'object') continue;
      const name = String(b.name || 'a build');
      take(b.helminth, name);
      if (b.extras && typeof b.extras === 'object') for (const x of Object.values(b.extras)) take(x && x.helminth, name);
    }
    return out;
  }
  // The builds that would subsume this Warframe: only its plain name matches (a Prime or Umbra is never subsumed).
  function subsumeFor(wanted, name) {
    const n = String(name || '');
    return wanted && !/ (Prime|Umbra)$/.test(n) && Array.isArray(wanted[n]) ? wanted[n].slice() : [];
  }

  // Which saved builds use a mod: { mod id: [build names] }. builds: the saved shapes ({ name, mods: [{ id }],
  // exilus, stance, aura, arcanes ... }); any field holding { id } or a list of them counts.
  function modsInUse(builds) {
    const out = {};
    const take = (id, name) => { if (typeof id !== 'string' || !id) return; (out[id] = out[id] || []); if (out[id].indexOf(name) < 0) out[id].push(name); };
    for (const b of builds || []) {
      if (!b || typeof b !== 'object') continue;
      const name = String(b.name || 'a build');
      for (const key of Object.keys(b)) {
        const v = b[key];
        if (Array.isArray(v)) { for (const x of v) if (x && typeof x === 'object') take(x.id, name); }
        else if (v && typeof v === 'object' && key !== 'polarities') take(v.id, name);
      }
    }
    return out;
  }
  // Selling or dissolving a mod: '' when no saved build uses it, else the warning.
  function sellCheck(modId, modName, builds) {
    const used = modsInUse(builds)[modId] || [];
    if (!used.length) return '';
    return (modName || 'This mod') + ' is used by ' + (used.length === 1 ? 'your build "' + used[0] + '"' : used.length + ' of your builds ("' + used.slice(0, 3).join('", "') + '"' + (used.length > 3 ? ' and more' : '') + ')') + '. Keep at least one.';
  }

  // Whether a name is on the player's keep list (names as typed in Settings; capitals and outer spaces do not matter).
  function keepHit(name, keep) {
    const n = String(name || '').trim().toLowerCase();
    return !!n && (Array.isArray(keep) ? keep : []).some(k => String(k || '').trim().toLowerCase() === n);
  }
  // (2026-12-25) Whether the keep list covers a thing that could be traded away: its own name, or, for a Prime part, the
  // name it begins with ("Nikana Prime" or "Nikana" keeps "Nikana Prime Hilt"), as Seshat's Selling tab reads the list.
  function keepCovers(name, keep) {
    const n = String(name || '').trim().toLowerCase(), part = /\bprime\b/.test(n);
    return !!n && (Array.isArray(keep) ? keep : []).some(k => { const w = String(k || '').trim().toLowerCase(); return !!w && (n === w || (part && n.startsWith(w + ' '))); });
  }
  // The keep list tidied: plain names, no doubles, at most 300.
  function keepList(list) {
    const out = [], seen = new Set();
    for (const k of Array.isArray(list) ? list : []) {
      const n = String(k == null ? '' : k).replace(/[<>]/g, '').trim().slice(0, 80), key = n.toLowerCase();
      if (n && !seen.has(key)) { seen.add(key); out.push(n); }
    }
    return out.slice(0, 300);
  }
  // (wave G [58], plan 27 item 4) Steps that use a thing up on other pages: selling, feeding the Helminth,
  // dissolving. o: { what: 'sell' | 'feed' | 'dissolve', name, use (how many go; default 1), held, reserved (what
  // your goals set aside of it, Seshat's earmarks), goals: [goal names that set it aside], keep (the keep list),
  // keepAlso: [other names whose keep-rule covers it, e.g. the Prime a part builds], builds: [saved build names that
  // use it] }. Returns { level: 'none' | 'info' | 'warn', lines: [sentences], text }.
  const VERB = { sell: 'Selling', feed: 'Feeding', dissolve: 'Dissolving' };
  function useUpCheck(o) {
    const c = o || {}, name = String(c.name || 'this'), use = Math.max(1, Number(c.use) || 1), held = Math.max(0, Number(c.held) || 0);
    const reserved = Math.max(0, Number(c.reserved) || 0), after = held - use, verb = VERB[c.what] || 'Using up';
    const lines = []; let level = 'none';
    const warn = t => { lines.push(t); level = 'warn'; }, info = t => { lines.push(t); if (level === 'none') level = 'info'; };
    const kept = [name].concat(Array.isArray(c.keepAlso) ? c.keepAlso : []).find(n => keepHit(n, c.keep));
    if (kept) warn('Your keep list names ' + (kept === name ? name : kept + ', which covers ' + name) + '.');
    const goals = Array.isArray(c.goals) ? c.goals.filter(Boolean) : [];
    const goalWords = goals.length ? ' (' + goals.slice(0, 3).join(', ') + (goals.length > 3 ? ' and more' : '') + ')' : '';
    if (reserved > 0 && after < reserved) warn(verb + ' ' + use + ' leaves ' + Math.max(0, after) + ' of the ' + reserved + ' your goals' + goalWords + ' set aside: you would have to get ' + (reserved - Math.max(0, after)) + ' again.');
    else if (reserved > 0) info('Your goals' + goalWords + ' set aside ' + reserved + ' of your ' + held + '; ' + (held - reserved) + ' are spare.');
    const builds = Array.isArray(c.builds) ? c.builds.filter(Boolean) : [];
    if (builds.length && after < 1) warn(name + ' is used by ' + (builds.length === 1 ? 'your build "' + builds[0] + '"' : builds.length + ' of your builds ("' + builds.slice(0, 3).join('", "') + '"' + (builds.length > 3 ? ' and more' : '') + ')') + ', and this is your last copy.');
    else if (builds.length) info(name + ' is used by ' + (builds.length === 1 ? 'your build "' + builds[0] + '"' : builds.length + ' of your builds') + '; you keep ' + after + ' after this.');
    if (level === 'warn' && STEP_OF[c.what]) lines.push(STEPS[STEP_OF[c.what]].loses);
    return { level, lines, text: lines.join(' ') };
  }
  const STEP_OF = { feed: 'helminthFeed', sell: 'sell', dissolve: 'dissolve' };
  STEPS.sell = { name: 'Selling', loses: 'The game does not buy back what you sell: getting it again means farming or trading for it.' };
  STEPS.dissolve = { name: 'Dissolving a mod', loses: 'Dissolving a mod gives Endo; the mod is gone.' };

  // The selling check (wave G [58]): before selling a Prime part, an item or a mod, is it still needed? o is
  // useUpCheck's, plus partOf: { name (what the part builds), owned (you hold one built), mastered } for a Prime
  // part or blueprint (missing or null for anything else). Returns { verdict: 'keep' | 'careful' | 'fine', lines,
  // text }: keep when a goal, a build or the keep list still needs it; careful when only mastery speaks against it.
  function sellAdvice(o) {
    const c = Object.assign({ what: 'sell' }, o || {});
    const u = useUpCheck(c), lines = u.lines.slice();
    let verdict = u.level === 'warn' ? 'keep' : 'fine';
    const p = c.partOf;
    if (p && p.name && !p.mastered) {
      lines.unshift(p.owned ? 'You hold ' + p.name + ' but have not mastered it yet: you could sell this once it is built.' : 'You do not hold ' + p.name + ' built, and Pantheon sees no mastery of it (one you built, mastered and sold does not show): this part builds it.');
      if (verdict === 'fine' && !p.owned) verdict = 'careful';
    }
    // unread: the goals or the saved builds could not be read (or not yet), so nothing can be called fine to sell.
    if (verdict === 'fine' && c.unread) { verdict = 'careful'; lines.push('Pantheon hasn\'t been able to read your goals and saved builds yet, so it can\'t tell whether one needs ' + (c.name || 'it') + '. Ask again in a moment.'); }
    if (verdict === 'fine' && !lines.length) lines.push('No goal, saved build or keep-rule of yours needs ' + (c.name || 'it') + '.');
    return { verdict, lines, text: lines.join(' ') };
  }

  // Forma on an item that is about to go (wave G [58]): a goal uses it up as a part of something else, or a saved
  // build's Helminth ability would subsume it. o: { name, usedBy: [goal names that use it up], subsumeFor: [build
  // names], sell: true when it is marked to sell }. Returns '' or the warning.
  function formaCheck(o) {
    const c = o || {}, name = String(c.name || 'This item');
    const used = Array.isArray(c.usedBy) ? c.usedBy.filter(Boolean) : [], sub = Array.isArray(c.subsumeFor) ? c.subsumeFor.filter(Boolean) : [];
    const why = [];
    if (used.length) why.push('your goal' + (used.length > 1 ? 's ' : ' ') + used.slice(0, 3).join(', ') + (used.length > 1 ? ' use' : ' uses') + ' it up as a part');
    if (sub.length) why.push('your build' + (sub.length > 1 ? 's ' : ' ') + '"' + sub.slice(0, 3).join('", "') + '" ' + (sub.length > 1 ? 'need' : 'needs') + ' it subsumed into the Helminth');
    if (c.sell) why.push('it is on your list to sell');
    return why.length ? 'Before you add a Forma to ' + name + ': ' + why.join('; ') + '. A Forma on it is lost with it.' : '';
  }
  const api = { STEPS, step, subsumeCheck, modsInUse, sellCheck, keepHit, keepCovers, keepList, useUpCheck, sellAdvice, formaCheck, subsumeWanted, subsumeFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonGuard = api;
})(typeof window !== 'undefined' ? window : globalThis);
