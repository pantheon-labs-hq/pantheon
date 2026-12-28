// The guard on the pages (wave G [58], plan 27 item 4): what your goals set aside, what your saved builds use and
// your keep list, gathered once for the pages that show a step the game cannot undo (Seshat's selling, the
// Helminth's feed planner, the Mods screen, the Forma planner). The checks themselves are PantheonGuard's
// (engine/guard.js). Uses main.js (api, account, gameFiles, catalogueBuild, userSettings), ganesha.js (ganeshaGoals,
// loadGaneshaGoals, ganeshaName, ganeshaBought) and PantheonGoals / PantheonSeshat. Reads the helper's saved builds
// and goals; sends and stores nothing. Pantheon sells, feeds, dissolves and adds Forma to nothing: it only warns.
'use strict';

let guardBuilds = null;     // [{ name, b }] every saved build (weapon, Warframe, companion), once read; undefined while reading
let guardBuildsUnread = false;
let guardCache = null;      // { sig, ctx }
// The saved builds, read once and again after one was saved or deleted (main.js's postJson calls guardForget()).
function guardLoadBuilds(redraw) {
  if (guardBuilds === null) {
    guardBuilds = undefined;
    guardBuildsUnread = false;   // a reading that fails: what the others gave is used, and the page is told (ctx.ready)
    const read = async url => { try { return (await api(url)).builds || []; } catch (e) { guardBuildsUnread = true; return []; } };
    Promise.all([read('/api/builds'), read('/api/framebuilds'), read('/api/gearbuilds')])
      .then(lists => { guardBuilds = [].concat(...lists).filter(b => b && typeof b === 'object'); guardCache = null; if (guardBuildsUnread) setTimeout(guardForget, 30000); if (redraw) redraw(); });   // (read again then, at the next look)
  }
  return Array.isArray(guardBuilds) ? guardBuilds : [];
}
function guardForget() { guardBuilds = null; guardCache = null; }

// What the guard knows now: { reserved: Map id -> { held, reserved, goals: [names] }, usedUp: Map id -> [goal names
// that use it up as a part], modsInUse: { id: [build names] }, subsume: { Warframe name: [build names whose Helminth
// ability would subsume it] }, keep, ready (goals and builds read) }.
function guardContext(redraw) {
  const builds = guardLoadBuilds(redraw);
  const goalsReady = typeof ganeshaGoals !== 'undefined' && goalsRead();
  if (!goalsReady && typeof loadGaneshaGoals === 'function' && typeof ganeshaGoals !== 'undefined' && ganeshaGoals === null) loadGaneshaGoals().then(() => { guardCache = null; if (redraw) redraw(); });
  const keep = typeof userSettings !== 'undefined' && userSettings ? userSettings.keep || [] : [];
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  const subsumed = guardSubsumed(), table = guardHelminthTable();
  const sig = [goalsReady ? JSON.stringify(ganeshaGoals) : '-', Array.isArray(guardBuilds) && !guardBuildsUnread, builds.length, JSON.stringify(subsumed), table.length, typeof catalogueBuild !== 'undefined' ? catalogueBuild : '', meta ? meta.key + '|' + meta.importedAt : '', JSON.stringify(keep)].join('#');
  if (guardCache && guardCache.sig === sig) return guardCache.ctx;
  const ctx = { reserved: new Map(), usedUp: new Map(), modsInUse: PantheonGuard.modsInUse(builds), subsume: PantheonGuard.subsumeWanted(builds, table, subsumed), keep, ready: goalsReady && Array.isArray(guardBuilds) && !guardBuildsUnread };
  if (goalsReady && typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportRecipes) {
    const index = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []);
    const acct = typeof account !== 'undefined' ? account : null;
    const active = ganeshaGoals.filter(g => !g.done);
    const plan = PantheonGoals.plan(active, index, acct, { bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined });
    const held = PantheonGoals.stockOf(acct, index).counts;
    const name = g => (typeof ganeshaName === 'function' ? ganeshaName(g.item) : String(g.item));
    for (const r of PantheonSeshat.earmarks(plan, held).rows) ctx.reserved.set(r.id, { held: r.held, reserved: r.reserved, goals: r.by.map(b => name(b.goal)) });
    // What a goal uses up as a part: a thing in hand below the goal's own item.
    for (const g of plan.goals) {
      const walk = (n, depth) => { if (!n) return; if (depth > 0 && n.have > 0) { const l = ctx.usedUp.get(n.id) || []; if (l.indexOf(name(g.goal)) < 0) l.push(name(g.goal)); ctx.usedUp.set(n.id, l); } for (const c of n.children || []) walk(c, depth + 1); };
      walk(g.tree, 0);
    }
  }
  guardCache = { sig, ctx };
  return ctx;
}
// The Warframes already subsumed, and the Helminth abilities with the Warframe each comes from ([] before they load).
function guardSubsumed() { return (typeof account !== 'undefined' && account && account.summary && account.summary.helminth && account.summary.helminth.subsumed) || []; }
function guardHelminthTable() {
  try { return typeof PantheonAbilities !== 'undefined' && typeof wiki !== 'undefined' && wiki && wiki.abilities ? PantheonAbilities.helminth(wiki.abilities) : []; } catch (e) { return []; }
}
// Choosing a Helminth ability that comes from another Warframe: what subsuming it uses up, Forma on it included
// (PantheonGuard.subsumeCheck). null when nothing needs subsuming.
function guardSubsumeNote(ability) {
  if (typeof PantheonGuard === 'undefined' || !ability) return null;
  const a = guardHelminthTable().find(x => x.name === ability);
  if (!a) return null;
  const acct = typeof account !== 'undefined' ? account : null;
  const owned = acct && Array.isArray(acct.arsenal) ? acct.arsenal.filter(x => x && x.source === 'Suits')
    .map(x => ({ name: x.name, builds: (x.builds || []).filter(c => (c.mods || []).some(Boolean)).length, forma: Number(x.forma) || 0 })) : null;
  const keep = typeof userSettings !== 'undefined' && userSettings ? userSettings.keep || [] : [];
  const c = PantheonGuard.subsumeCheck({ ability: a.name, frame: a.frame, subsumed: guardSubsumed(), owned, keep });
  return c.needed ? guardNote(c, { 'data-guard-subsume': a.frame }) : null;
}
// One check's sentences as a note: a warning, or quiet information.
function guardNote(check, attrs) {
  if (!check || !check.text || check.level === 'none') return null;
  const warn = check.level === 'warn' || check.verdict === 'keep' || check.verdict === 'careful';
  return el('p', Object.assign({ class: warn ? 'lo-message guard-note' : 'dim guard-note', role: 'note', 'data-guard': warn ? 'warn' : 'info' }, attrs || {}), (warn ? '⚠ ' : '') + check.text);
}
// The selling check for one thing (an item id and its name). For a Prime part or blueprint, partOf names the Prime it
// builds, with whether the account holds it built and mastered.
function guardSellAdvice(id, name, count) {
  const ctx = guardContext(typeof seshatRedraw === 'function' ? seshatRedraw : null), plain = PantheonGoals.plainId(id), r = ctx.reserved.get(plain) || ctx.reserved.get(id);
  const prime = /^(.+? Prime)\b/.exec(String(name || ''));
  let partOf = null;
  if (prime && !/^.+ Prime$/.test(String(name || ''))) {
    const owned = ((typeof account !== 'undefined' && account && account.arsenal) || []).filter(a => a && a.name === prime[1]);
    partOf = { name: prime[1], owned: owned.length > 0, mastered: owned.some(a => a.mastered) };
  }
  return PantheonGuard.sellAdvice({ name, held: r ? r.held : count, reserved: r ? r.reserved : 0, goals: r ? r.goals : [], keep: ctx.keep, keepAlso: partOf ? [partOf.name] : [],
    builds: ctx.modsInUse[id] || [], partOf, unread: !ctx.ready });
}
