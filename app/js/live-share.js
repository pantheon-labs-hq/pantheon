// One shared look at the live view for the social features (asked by the lead on 2026-12-20: "make them share one
// /api/live read (one timer through PantheonActive, with subscribers), so the helper answers once per interval ...
// Keep each feature's own rate limits"). Presence (every 30 s), People you played with (every minute) and the help
// parts (every minute, not while hidden) subscribe here instead of each keeping a timer. One PantheonActive loop runs
// every 30 s; each round runs the subscribers that are due, and liveRead() gives every one of them the same answer, so
// the helper is asked for /api/live at most once a round (measured: 3 reads a minute before, 2 after).
'use strict';

const LIVE_SHARE_MS = 30000;     // the shared round: the shortest period of a subscriber
const LIVE_FRESH_MS = 5000;      // an answer this new is given again instead of asking the helper
const LIVE_SLACK_MS = 2000;      // a subscriber this close to due runs in this round (rounds drift by the time a run takes)
const liveShare = { subs: [], timer: null, view: null, at: 0, reading: null };

// The live view (the helper's /api/live answer's .live), read once for everyone in a round. ask: a request of the
// tests' own, which is always asked (and not kept). null when the helper does not answer.
async function liveRead(ask) {
  if (ask) { try { return (await ask('/api/live')).live; } catch (e) { return null; } }
  const now = Date.now();
  if (liveShare.at && now - liveShare.at < LIVE_FRESH_MS) return liveShare.view;
  if (!liveShare.reading) {
    liveShare.reading = (async () => {
      let view = null;
      try { view = (await api('/api/live')).live; } catch (e) { view = null; }
      Object.assign(liveShare, { view, at: Date.now(), reading: null });
      return view;
    })();
  }
  return liveShare.reading;
}

// Adds a subscriber: run() every ms (a multiple of the round, at least one round), while hidden only when
// whenHidden is 'run'. run reads the view with liveRead() when it needs it. Returns { stop() }.
function liveSubscribe(name, ms, run, opts) {
  const o = opts || {}, sub = { name, ms: Math.max(LIVE_SHARE_MS, ms || 0), run, hidden: o.whenHidden === 'pause' ? 'pause' : 'run', last: 0, busy: false };
  liveShare.subs.push(sub);
  liveShareStart();
  return { stop() { liveShare.subs = liveShare.subs.filter(s => s !== sub); } };
}
// One round: the subscribers that are due, one after another (they share the one read).
async function liveShareTick() {
  const now = Date.now(), hidden = typeof PantheonActive !== 'undefined' && PantheonActive.state() === 'hidden';
  let n = 0;
  for (const s of [...liveShare.subs]) {
    if (s.busy || (hidden && s.hidden === 'pause') || now - s.last < s.ms - LIVE_SLACK_MS) continue;
    s.last = now; s.busy = true; n++;
    try { await s.run(); } catch (e) { /* the next round */ } finally { s.busy = false; }
  }
  return n;
}
function liveShareStart() {
  if (liveShare.timer || typeof PantheonActive === 'undefined') return;
  liveShare.timer = PantheonActive.every(LIVE_SHARE_MS, liveShareTick, { whenAway: 'run', whenHidden: 'run' });
}
