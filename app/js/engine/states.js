// Pantheon engine: the shared states of a game thing for an account (index plan, 2026-12-19). Pure functions, no
// file or network access.
// Each state is defined once here, with the word every page shows for it: the codex card's chips (blocks.js
// codexCard), Muninn's and Lugh's views, Mimir's "Your copy". What makes a thing owned or mastered is the engine's
// one rule for each (PantheonProgress.isOwned and isMastered, engine/progress.js); this file names the states and
// puts them in one order.
'use strict';

(function (global) {
  // id, the chip's word, and a tone the card colours it by (good, info, warn, dim).
  const STATES = [
    { id: 'owned', label: 'Owned', tone: 'good' },
    { id: 'mastered', label: 'Mastered', tone: 'good' },
    { id: 'levelling', label: 'Levelling', tone: 'info' },
    { id: 'maxed', label: 'Maxed', tone: 'good' },
    { id: 'notOwned', label: 'Not owned', tone: 'dim' },
    { id: 'builtBefore', label: 'Built before', tone: 'dim' },
    { id: 'blueprint', label: 'Blueprint', tone: 'dim' },
    { id: 'buildable', label: 'Can build', tone: 'info' },
    { id: 'vaulted', label: 'Vaulted', tone: 'warn' },
    // (Prime Resurgence) still vaulted, but Varzia sells its relics now: { resurgence: <ms it ends> } says until when
    { id: 'resurgence', label: 'Vaulted \u00b7 at Varzia now', tone: 'info' },
    { id: 'tradeable', label: 'Tradeable', tone: 'dim' },
    { id: 'new', label: 'New', tone: 'info' },
    { id: 'mrLocked', label: 'Mastery Rank too low', tone: 'warn' },
    { id: 'setAside', label: 'Set aside', tone: 'info' },
    { id: 'spare', label: 'Spare', tone: 'dim' }
  ];
  const BY_ID = new Map(STATES.map((s, i) => [s.id, Object.assign({ order: i }, s)]));
  function info(id) { return BY_ID.get(id) || null; }
  function label(id) { const s = BY_ID.get(id); return s ? s.label : ''; }
  // A list of state ids, known ones only, each once, in the one order (owned before mastered before ...).
  function ordered(ids) {
    const seen = new Set();
    return (ids || []).filter(id => BY_ID.has(id) && !seen.has(id) && seen.add(id)).sort((a, b) => BY_ID.get(a).order - BY_ID.get(b).order);
  }
  // A state chip's words: "Mastery Rank too low" says the rank when it is given ({ mrLocked: 12 } -> "Needs Mastery Rank 12").
  function chipText(id, value) {
    if (id === 'mrLocked' && Number(value) > 0) return 'Needs Mastery Rank ' + Number(value);
    if (id === 'resurgence' && typeof value === 'number' && value > 0) {
      const d = new Date(Number(value));
      // (PantheonFormat: the one locale; without it, the day and the month's short English name.)
      const F = global.PantheonFormat, MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      if (!isNaN(d.getTime())) return 'Vaulted \u00b7 at Varzia until ' + (F && F.when ? F.when(d.getTime(), { day: 'numeric', month: 'short' }) : d.getDate() + ' ' + MON[d.getMonth()]);
    }
    if (id === 'levelling' && value && value.rank != null) return 'Rank ' + value.rank + (value.max ? ' of ' + value.max : '');
    return label(id);
  }

  const api = { STATES, info, label, ordered, chipText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonStates = api;
})(typeof window !== 'undefined' ? window : globalThis);
