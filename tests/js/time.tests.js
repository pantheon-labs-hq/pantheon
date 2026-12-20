// Tests for days, weeks and units (engine/time.js). The UTC cases are shared with the suite's helper check
// (tests/fixtures/time/cases.js); the local ones are worked out from the browser's own clock.
'use strict';

(function (T) {
  const Ti = window.PantheonTime;
  T('Time: the UTC day and the week\'s Monday 00:00 UTC for the shared made-up times (the helper is checked on the same list)', () =>
    window.PantheonTimeCases.every(([t, day, week]) => Ti.utcDay(t) === day && Ti.weekStart(t) === week && Ti.nextWeekStart(t) === week + Ti.WEEK && Ti.utcDayStart(t) + Ti.DAY === Ti.nextUtcDay(t)));
  T('Time: a local day\'s key, its start, back from the key, and the next day', () => {
    const t = new Date(2026, 2, 29, 13, 5).getTime(), k = Ti.localDay(t);
    return k === '2026-03-29' && Ti.localDayStart(t) === new Date(2026, 2, 29).getTime() && Ti.localDayOf(k) === new Date(2026, 2, 29).getTime() &&
      Ti.nextLocalDay('2026-12-31') === '2027-01-01' && Ti.nextLocalDay('2024-02-28') === '2024-02-29' && Ti.localDayOf('not a day') === null && Ti.localDay(NaN) === null && Ti.localDay(undefined) === null;
  });
  T('Time: the local ISO week, as the explorer groups by it', () =>
    Ti.localIsoWeek(new Date(2026, 10, 26).getTime()) === '2026-W48' && Ti.localIsoWeek(new Date(2027, 0, 1).getTime()) === '2026-W53' && Ti.localIsoWeek(new Date(2024, 11, 30).getTime()) === '2025-W01');
  T('Time: units are milliseconds; seconds are converted where read, never guessed', () =>
    Ti.ms.HOUR === 3600000 && Ti.WEEK === 604800000 && Ti.fromSeconds(1766102400) === 1766102400000 && Ti.fromSeconds('2.5') === 2500 && Ti.fromSeconds(null) === null && Ti.fromSeconds('x') === null);
})(window.PantheonTest);
