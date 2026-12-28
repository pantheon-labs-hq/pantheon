// Pantheon formatting: how numbers, shares, lengths of time, countdowns, dates and plurals are written, in one place.
// What it is for: every page (and the engine's sentences) writes a number or a time through here, so they read alike
// everywhere and follow one choice of locale: the setting "locale" (Settings > Look), or this PC's own when it is ''.
// Nothing else calls toLocaleString (the suite's guard test looks). It sends nothing and reads nothing; the setting is
// handed in by main.js (PantheonFormat.localeFrom).
// What it refuses: a value that is not a number reads as "—" (num, pct) or "" (span, left, when), never "NaN".
'use strict';

(function (global) {
  const DASH = '—';
  let localeOf = () => '';
  const cache = new Map();
  // The locale in use: the setting, else this PC's (the browser's own list), else en-US.
  function locale() {
    const set = String(localeOf() || '');
    if (set && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(set)) return set;
    const nav = typeof navigator !== 'undefined' && navigator.language ? navigator.language : '';
    return nav || 'en-US';
  }
  // main.js: where the setting is read (a function, so a changed setting is used at once).
  function localeFrom(fn) { if (typeof fn === 'function') localeOf = fn; }
  function nf(opts) {
    const key = locale() + '|' + JSON.stringify(opts || {});
    let f = cache.get(key);
    if (!f) {
      // An engine without Intl (or a locale it refuses) still writes the number: plainly, never throwing.
      try { f = new Intl.NumberFormat(locale(), opts || undefined); } catch (e) {
        try { f = new Intl.NumberFormat('en-US', opts || undefined); } catch (e2) { f = { format: n => String(Math.round(n * 1000) / 1000) }; }
      }
      cache.set(key, f);
    }
    return f;
  }
  const finite = v => v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));

  // A number with the locale's grouping ("12,345", "12.345"); digits: the most decimals shown (default up to 3, as
  // toLocaleString does); min: the fewest.
  function num(v, digits, min) {
    if (!finite(v)) return DASH;
    const o = {};
    if (digits != null) o.maximumFractionDigits = Math.max(0, Math.min(20, digits));
    if (min != null) o.minimumFractionDigits = Math.max(0, Math.min(o.maximumFractionDigits != null ? o.maximumFractionDigits : 20, min));
    return nf(o).format(Number(v));
  }
  // Any options Intl.NumberFormat takes (compact, currency-like styles), with the one locale.
  function numWith(v, opts) { return finite(v) ? nf(opts || {}).format(Number(v)) : DASH; }
  // A share (0.256) as a percent ("25.6%"); digits: decimals shown (default 1). pctOf: a number already in percent.
  function pct(share, digits) { return finite(share) ? num(Number(share) * 100, digits == null ? 1 : digits) + '%' : DASH; }
  function pctOf(percent, digits) { return finite(percent) ? num(Number(percent), digits == null ? 1 : digits) + '%' : DASH; }

  // A length of time in words: "2 d 3 h", "4 h 10 min", "25 min", "under a minute"; with seconds (opts.seconds, for
  // a running countdown): "3 h 12 min", "12 min 05 s", "45 s". "" for nothing or not known.
  function span(ms, opts) {
    if (!finite(ms) || !(Number(ms) > 0)) return '';
    const o = opts || {}, t = Number(ms);
    if (o.seconds) {
      const s = Math.ceil(t / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
      if (d > 0) return d + ' d ' + h + ' h';
      if (h > 0) return h + ' h ' + String(m).padStart(2, '0') + ' min';
      if (m > 0) return m + ' min ' + String(sec).padStart(2, '0') + ' s';
      return sec + ' s';
    }
    const d = Math.floor(t / 86400000), h = Math.floor((t % 86400000) / 3600000), m = Math.floor((t % 3600000) / 60000);
    if (d > 0) return d + ' d' + (h ? ' ' + h + ' h' : '');
    if (h > 0) return h + ' h' + (m ? ' ' + m + ' min' : '');
    return m > 0 ? m + ' min' : 'under a minute';
  }
  // Time left until `to` (unix ms): span(to - now), "ended" once it has passed, "" when `to` is not known.
  function left(to, now, opts) {
    if (!finite(to) || !(Number(to) > 0)) return '';
    const ms = Number(to) - (finite(now) ? Number(now) : Date.now());
    return ms > 0 ? span(ms, opts) : 'ended';
  }
  // How long ago: "just now", "5 minutes ago", "3 hours ago", "6 days ago", "2 weeks ago", "4 months ago", "1 year ago";
  // "" for no date. A time in the future (a clock off) is "just now".
  function ago(at, now) {
    if (!finite(at) || !(Number(at) > 0)) return '';
    const s = Math.floor(((finite(now) ? Number(now) : Date.now()) - Number(at)) / 1000);
    const say = (n, unit) => plural(n, unit) + ' ago';
    if (s < 1) return 'just now';
    if (s < 60) return say(s, 'second');
    if (s < 3600) return say(Math.floor(s / 60), 'minute');
    if (s < 86400) return say(Math.floor(s / 3600), 'hour');
    const d = Math.floor(s / 86400);
    if (d < 7) return say(d, 'day');
    if (d < 30) return say(Math.floor(d / 7), 'week');
    if (d < 365) return say(Math.max(1, Math.floor(d / 30)), 'month');
    return say(Math.floor(d / 365), 'year');
  }
  // A date and time in the one locale. how: 'minute' (default: date and time to the minute), 'date', 'time',
  // 'short' (day, month, hour and minute), or Intl options of its own. "" for no time.
  const WHEN = {
    minute: { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' },
    date: { year: 'numeric', month: 'numeric', day: 'numeric' },
    time: { hour: 'numeric', minute: '2-digit' },
    short: { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }
  };
  // A formatter is kept for each locale and shape: toLocaleString makes a new one every time, which was a sixth of the
  // Missions page's opening (a date in each of its rows).
  const dates = new Map();
  function dateFormat(opts) {
    const key = locale() + '|' + JSON.stringify(opts);
    let f = dates.get(key);
    if (!f) { f = new Intl.DateTimeFormat(locale(), opts); dates.set(key, f); }
    return f;
  }
  function when(at, how) {
    if (!finite(at) || !(Number(at) > 0)) return '';
    const opts = typeof how === 'object' && how ? how : WHEN[how || 'minute'] || WHEN.minute;
    try { return dateFormat(opts).format(new Date(Number(at))); } catch (e) {
      try { return new Date(Number(at)).toLocaleString('en-US', opts); } catch (e2) { return new Date(Number(at)).toISOString().slice(0, 16).replace('T', ' '); }
    }
  }
  // "1 mod", "3 mods", "2 abilities" (many: the plural when it is not one + 's'); the count written with num.
  function plural(n, one, many) { return num(n) + ' ' + word(n, one, many); }
  // The word alone ("mod" or "mods"), and the ending alone ("" or "s"), for sentences that write the count elsewhere.
  // (The words must be text: anything else is left out, never written as "NaN" or "[object Object]".)
  function word(n, one, many) {
    const o = typeof one === 'string' ? one : '';
    return Number(n) === 1 ? o : (typeof many === 'string' ? many : o + 's');
  }
  function s(n) { return Number(n) === 1 ? '' : 's'; }

  const api = { DASH, locale, localeFrom, num, numWith, pct, pctOf, span, left, ago, when, plural, word, s };
  global.PantheonFormat = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
