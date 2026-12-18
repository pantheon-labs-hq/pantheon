// Tests for the DE check on the page (app/js/de-check-page.js, plan 52): what Hermes and the account line say about a
// report, and when the day's report is saved, over made-up reports. The page's globals are set for each test and put back.
'use strict';

(function (T) {
  const D = window.PantheonDeCheck, day = 86400000;
  const withPage = fn => {
    const had = { userSettings: window.userSettings, state: deCheckState };
    window.userSettings = { deCheck: 'on', deFill: 'on' };
    try { return fn(); } finally { window.userSettings = had.userSettings; deCheckState = had.state; }
  };
  const profile = at => ({ fetchedAt: at, masteryRank: 21, mastered: [{ item: '/Made/Up/GunA', xp: 450000 }], standing: [{ tag: 'SyndB', standing: 900, title: 1 }] });
  const inv = () => ({ PlayerLevel: 20, XPInfo: [{ ItemType: '/Made/Up/GunA', XP: 100000 }], Affiliations: [{ Tag: 'SyndB', Standing: 500, Title: 1 }] });
  const report = (at, snap) => D.compare({ profile: profile(at), inventory: inv(), snapshotAt: snap });

  // (Bug hunt 3, BH3-060) An equal time was said as "older than Pantheon's copy".
  T('DE check page (BH3-060): Hermes says a reading from the same moment as the copy, or a copy with no time, as such; newer and older as before', () => withPage(() => {
    const said = (at, snap) => { deCheckState = { key: 'k', report: report(at, snap), filled: 0, problem: '', watch: null, days: [] }; return deCheckBox().textContent; };
    const now = Date.now();
    return /at the same moment as Pantheon's copy/.test(said(now, now)) && /when Pantheon's copy was read is not known/.test(said(now, 0))
      && /newer than Pantheon's copy/.test(said(now, now - 1000)) && /older than Pantheon's copy/.test(said(now - 1000, now));
  }));
})(window.PantheonTest);
