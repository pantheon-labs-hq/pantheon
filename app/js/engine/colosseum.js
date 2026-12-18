// Pantheon engine: the Colosseum's core (wave G [65]): the Pantheon Trainer's lessons and how far a recording session
// has come in each, worked out as the trainer's own window does (trainer/Pantheon.Trainer.psm1, Get-PantheonMetric,
// Get-PantheonTaskCount, Get-PantheonTrainerTasks), so a slim view inside Pantheon can show the same progress.
// Pure: no file, screen or network access. It reads the trainer's curriculum (trainer/curriculum.json: tasks with id,
// title, how, metric, target, perBucket) and a session summary (the trainer's tally: kills, barFrames, colours.armour,
// dots.Toxin, buckets [fill tenths], ...). Nothing here captures the screen. The owner set its scope on 2026-12-18
// ("Accept proposal", plan 62): progress only, read-only from the Trainer's folder (the helper's /api/colosseum gives
// the lessons and each finished recording's counts), in a tab of Thoth, shown only where the Trainer has been used.
'use strict';

(function (global) {
  // A value in the summary by a dotted path ("kills", "colours.armour", "dots.Toxin"); the trainer's "colour." is
  // "colours.". 0 when it is not there or not a number.
  function valueAt(summary, metric) {
    let v = summary;
    for (const part of String(metric || '').replace(/^colour\./, 'colours.').split('.')) {
      if (v == null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, part)) return 0;
      v = v[part];
    }
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? n : 0;
  }
  // A task's metric: a value, or "bucketsCovered" (fill tenths with at least perBucket frames).
  function metric(summary, name, perBucket) {
    if (!summary) return 0;
    if (name === 'bucketsCovered') return (Array.isArray(summary.buckets) ? summary.buckets : []).filter(b => Number(b) >= (Number(perBucket) || 0)).length;
    return valueAt(summary, name);
  }
  // How many a task has seen since zero (the summary when Reset was pressed; null = from the start), never below 0.
  // For bucketsCovered a tenth counts when it gained at least perBucket frames since zero.
  function taskCount(summary, zero, name, perBucket) {
    if (!summary) return 0;
    const per = Number(perBucket) || 0;
    if (name === 'bucketsCovered') {
      const b = Array.isArray(summary.buckets) ? summary.buckets : [], z = zero && Array.isArray(zero.buckets) ? zero.buckets : [];
      let n = 0;
      for (let i = 0; i < b.length; i++) if ((Number(b[i]) || 0) - (Number(z[i]) || 0) >= per) n++;
      return n;
    }
    let v = metric(summary, name, per);
    if (zero) v -= metric(zero, name, per);
    return Math.max(0, v);
  }
  // Each lesson with have / need / done; `current` marks the first not done (the one the trainer suggests next).
  // Returns { tasks: [{ id, title, how, metric, perBucket, have, need, done, current, share }], done, of, current (id or null) }.
  function lessons(curriculum, summary, zero) {
    const list = (curriculum && Array.isArray(curriculum.tasks) ? curriculum.tasks : Array.isArray(curriculum) ? curriculum : []).filter(t => t && t.id && t.metric);
    const tasks = list.map(t => {
      const per = Number(t.perBucket) || 0, need = Math.max(0, Math.floor(Number(t.target) || 0)), have = taskCount(summary, zero, String(t.metric), per);
      return { id: String(t.id), title: String(t.title || t.id), how: String(t.how || ''), metric: String(t.metric), perBucket: per, have, need, done: have >= need, current: false,
        share: need > 0 ? Math.min(1, have / need) : 1 };
    });
    const cur = tasks.find(t => !t.done);
    if (cur) cur.current = true;
    return { tasks, done: tasks.filter(t => t.done).length, of: tasks.length, current: cur ? cur.id : null };
  }

  // Recordings' counts added up (the trainer's Add-PantheonTrainerSummary, the counted fields only): numbers field by
  // field, colours / dots / statuses name by name, buckets tenth by tenth.
  function sum(list) {
    const out = { colours: {}, dots: {}, statuses: {}, buckets: [] };
    const n = v => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x > 0 ? x : 0; };
    for (const c of list || []) {
      if (!c || typeof c !== 'object') continue;
      for (const [k, v] of Object.entries(c)) {
        if (k === 'buckets') (Array.isArray(v) ? v : []).slice(0, 10).forEach((b, i) => { out.buckets[i] = (out.buckets[i] || 0) + n(b); });
        else if (k === 'colours' || k === 'dots' || k === 'statuses') { for (const [g, x] of Object.entries(v || {})) out[k][g] = (out[k][g] || 0) + n(x); }
        else if (typeof v !== 'object') out[k] = (out[k] || 0) + n(v);
      }
    }
    return out;
  }
  // The Colosseum tab's figures from /api/colosseum ({ installed, lessons, recordings [{ session, startedAt, stoppedAt,
  // counts }] newest first, noTally }): the lessons over every recording, and over the newest one alone.
  // { installed, recordings, noTally, all, last (null with no recording), lastAt }.
  function view(data) {
    const d = data || {}, recs = Array.isArray(d.recordings) ? d.recordings.filter(r => r && r.counts) : [];
    const cur = Array.isArray(d.lessons) ? d.lessons : [];
    return { installed: !!d.installed, recordings: recs.length, noTally: Math.max(0, Number(d.noTally) || 0),
      all: lessons(cur, sum(recs.map(r => r.counts)), null), last: recs.length ? lessons(cur, recs[0].counts, null) : null,
      lastAt: recs.length ? Number(recs[0].stoppedAt || recs[0].startedAt) || null : null };
  }

  const api = { valueAt, metric, taskCount, lessons, sum, view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonColosseum = api;
})(typeof window !== 'undefined' ? window : globalThis);
