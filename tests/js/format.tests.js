// Tests for the one way numbers, shares, lengths of time, dates and plurals are written (format.js), on made-up
// values. The locale is set to en-US for the checks and handed back afterwards.
'use strict';

(function (T) {
  const F = window.PantheonFormat, D = 86400000, H = 3600000, M = 60000;
  const as = (loc, fn) => { let r; F.localeFrom(() => loc); try { r = fn(); } finally { F.localeFrom(() => ''); } return r; };
  T('Format: numbers and shares in the chosen locale, a dash for what is not a number', () => as('en-US', () =>
    F.num(12345.678) === '12,345.678' && F.num(12345.678, 1) === '12,345.7' && F.num(2, 2, 2) === '2.00' && F.num(NaN) === F.DASH && F.num(null) === F.DASH &&
    F.num('') === F.DASH && F.pct(0.256) === '25.6%' && F.pct(0.5, 0) === '50%' && F.pctOf(12.34) === '12.3%' && F.pct('x') === F.DASH &&
    as('de-DE', () => F.num(12345.6)) === '12.345,6'));
  T('Format: a bad locale setting falls back to this PC\'s, never throws', () => as('not a locale!', () => F.locale() !== 'not a locale!' && F.num(1) === '1'));
  T('Format: lengths of time, countdowns with seconds, and time left', () =>
    F.span(2 * D + 3 * H + 5 * M) === '2 d 3 h' && F.span(4 * H + 10 * M) === '4 h 10 min' && F.span(25 * M) === '25 min' && F.span(30000) === 'under a minute' &&
    F.span(0) === '' && F.span(null) === '' && F.span(3 * H, { seconds: true }) === '3 h 00 min' && F.span(12 * M + 5000, { seconds: true }) === '12 min 05 s' &&
    F.span(500, { seconds: true }) === '1 s' && F.left(1000 + 2 * H, 1000) === '2 h' && F.left(1000, 2000) === 'ended' && F.left(null, 1) === '');
  T('Format: how long ago', () => {
    const now = Date.UTC(2026, 5, 1), at = s => F.ago(now - s * 1000, now);
    return at(0) === 'just now' && at(1) === '1 second ago' && at(90) === '1 minute ago' && at(7200) === '2 hours ago' && at(3 * 86400) === '3 days ago' &&
      at(15 * 86400) === '2 weeks ago' && at(400 * 86400) === '1 year ago' && F.ago(0, now) === '' && F.ago(now + 5000, now) === 'just now';
  });
  T('Format: plurals, the word alone and the ending alone', () => as('en-US', () =>
    F.plural(1, 'mod') === '1 mod' && F.plural(2, 'mod') === '2 mods' && F.plural(1200, 'relic') === '1,200 relics' && F.plural(2, 'ally', 'allies') === '2 allies' &&
    F.word(1, 'mod') === 'mod' && F.word(0, 'mod') === 'mods' && F.word(3, ' left', '') === '' && F.s(1) === '' && F.s(2) === 's'));
  T('Format: dates in the chosen locale, to the minute by default, "" for none', () => {
    const t = new Date(2026, 11, 19, 7, 53, 54).getTime();
    return as('en-US', () => F.when(t) === '12/19/2026, 7:53 AM' && F.when(t, 'date') === '12/19/2026' && F.when(0) === '' && F.when(NaN) === '') &&
      as('en-GB', () => F.when(t, 'date')) === '19/12/2026';
  });
})(window.PantheonTest);
