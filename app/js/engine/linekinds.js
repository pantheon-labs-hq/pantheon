// Pantheon engine: the kinds of EE.log line (update readiness 2, 2026-12-18; pure functions, no file or network access).
// What it is for: after a game update, show which kinds of line the game's log writes that no reader of Pantheon's
// looks for, and which first appeared on the newest game build, so the new ones stand out (on the Tau update these
// were new Lua scripts, plain-word vendor options and rank-ups told only as voice lines).
// Input: the helper's line-kinds.json as /api/eelog/kinds sends it ({ build, builds: [{ build, firstAt }], kinds:
// { key: { count, firstBuild, lastBuild, firstAt, lastAt, known, sample } } }); the helper has taken player names,
// ids and long numbers out. It sends nothing.
// What it refuses: to call a kind new when only one game build has been counted (everything is new the first time).
'use strict';

(function (global) {
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

  // The kinds as a list: { key, channel, count, firstBuild, lastBuild, firstAt, lastAt, known, sample }.
  function list(doc) {
    const kinds = doc && doc.kinds && typeof doc.kinds === 'object' ? doc.kinds : {};
    return Object.keys(kinds).map(key => {
      const k = kinds[key] || {};
      return { key, channel: String(key).split(' [')[0], count: num(k.count), firstBuild: String(k.firstBuild || ''), lastBuild: String(k.lastBuild || ''),
        firstAt: num(k.firstAt), lastAt: num(k.lastAt), known: k.known === true, sample: String(k.sample || '') };
    });
  }

  // What the page shows. opts.limit: the most of each list (default 40).
  //   build         the newest game build counted
  //   earlier       whether an earlier build was counted too (only then can a kind be new)
  //   total, known, unknown, lines   counts of kinds (lines: of log lines)
  //   fresh         kinds first seen on the newest build, not known first, then by count
  //   unknownTop    kinds no reader knows, by count
  //   line          one sentence for the top of the section
  function summary(doc, opts) {
    const limit = (opts && opts.limit) || 40;
    const all = list(doc);
    const builds = doc && Array.isArray(doc.builds) ? doc.builds.filter(b => b && b.build) : [];
    const build = String((doc && doc.build) || (builds.length ? builds[builds.length - 1].build : ''));
    const earlier = builds.some(b => b.build !== build);
    const byCount = (a, b) => b.count - a.count || (a.key < b.key ? -1 : 1);
    const fresh = earlier ? all.filter(k => k.firstBuild === build).sort((a, b) => (a.known - b.known) || byCount(a, b)) : [];
    const unknown = all.filter(k => !k.known).sort(byCount);
    const lines = all.reduce((s, k) => s + k.count, 0);
    let line;
    if (!all.length) line = 'No lines counted yet. They are counted each time Pantheon reads EE.log.';
    else if (!earlier) line = all.length + ' kinds of line counted on this game version; ' + unknown.length + ' of them no reader of Pantheon\'s looks for. Kinds that first appear after the next game update will be marked new.';
    else line = fresh.length + PantheonFormat.word(fresh.length, ' kind of line is', ' kinds of line are') + ' new on game version ' + build + (fresh.length ? ' (' + fresh.filter(k => !k.known).length + ' not read by Pantheon)' : '') + '; ' + unknown.length + ' of ' + all.length + ' kinds in all are not read.';
    return { build, earlier, total: all.length, known: all.length - unknown.length, unknown: unknown.length, lines,
      fresh: fresh.slice(0, limit), freshCount: fresh.length, unknownTop: unknown.slice(0, limit), line };
  }

  const api = { list, summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonLineKinds = api;
})(typeof window !== 'undefined' ? window : globalThis);
