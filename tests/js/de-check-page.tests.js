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

  // (Bug hunt 3, BH3-061) A check run today against an 11-day-old reading said "Last checked ... 11 days ago".
  T('DE check page (BH3-061): the account line goes by when the check ran, and names the reading\'s date when it is from another day', () => withPage(() => {
    const now = Date.now(), r = report(now - 11 * day, now - 12 * day);
    deCheckState = { key: 'k', report: r, ranAt: now, filled: 0, problem: '', watch: null, days: [] };
    const old = deCheckLine(false).textContent;
    deCheckState = { key: 'k', report: report(now, now - day), ranAt: now, filled: 0, problem: '', watch: null, days: [] };
    const fresh = deCheckLine(false).textContent;
    deCheckState = { key: 'k', report: r, ranAt: now - 3 * day, filled: 0, problem: '', watch: null, days: [] };
    const before = deCheckLine(false).textContent;
    return /^Checked against DE's profile today \(DE's profile read .+\): no disagreements\./.test(old)
      && /^Checked against DE's profile today: no disagreements\./.test(fresh)
      && before.indexOf('Last checked against DE\'s profile ' + new Date(now - 3 * day).toLocaleDateString()) === 0;
  }));

  // (Bug hunt 3, BH3-062) A newer import the same day was not checked into the day's report again.
  T('DE check page (BH3-062): the day\'s report is saved again for the same reading of DE\'s when the copy was imported after it was kept; not again for the same reading and copy', () => {
    const kept = { report: { profileAt: 5000, at: 6000 } };
    return deCheckSaveDue(kept, { at: 5000 }, 7000) === true && deCheckSaveDue(kept, { at: 5000 }, 5500) === false && deCheckSaveDue(kept, { at: 5000 }, 6000) === false
      && deCheckSaveDue(kept, { at: 8000 }, 5500) === true && deCheckSaveDue(null, { at: 5000 }, 5500) === true && deCheckSaveDue({ report: null }, { at: 5000 }, 0) === true;
  });

  // (Bug hunt 3, BH3-031) Ebisu showed New Loka at "0 / 5,000" after Hermes said DE's 1,500 was filled: the account was
  // built from the filled copy, but accountInventory (read by Ebisu, Kairos, the Spiral Forecast, the Friends share and
  // the update check) was the copy without DE's values. main.js is read as text (the test page does not load it).
  // (2026-12-19, data convergence step 3) Two ways now: built from the account record, the copy with the record's values
  // laid over it (byRec.inv); before the record is there, the copy the DE check filled. Either way the one built from.
  T('DE check page (BH3-031): main.js keeps the copy with DE\'s values filled in as accountInventory, the one the account is built from', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/js/main.js', false); x.send();
    const src = x.responseText, from = src.indexOf('const byRec = '), block = from < 0 ? '' : src.slice(from, src.indexOf('accountLoadedFor = stamp', from));
    const set = block.match(/\baccountInventory = (\w+);/);
    return from > 0 && !!set && set[1] === 'checked' && /checked = byRec\.inv;/.test(block) && /buildAccount\(accountInventoryNow = now\(byRec\.inv\),/.test(block) &&
      /checked = typeof deCheckRun === 'function' \? await deCheckRun\(meta, inv\) : inv;/.test(block) && /withEeLog\(checked, ee\)/.test(block);
  });
})(window.PantheonTest);
