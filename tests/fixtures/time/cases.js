// Made-up times (unix ms) with the UTC day and the week's start (Monday 00:00 UTC) each must give, read by both the
// engine test (tests/js/time.tests.js) and the suite's helper check (Pantheon.Time.psm1): the same input through both.
window.PantheonTimeCases = [
  [0, "1970-01-01", -259200000],
  [345600000, "1970-01-05", 345600000],
  [1766102400000, "2025-12-19", 1765756800000],
  [1766361599999, "2025-12-21", 1765756800000],
  [1766361600000, "2025-12-22", 1766361600000],
  [1798761599000, "2026-12-31", 1798416000000],
  [1709164800000, "2024-02-29", 1708905600000]
];
