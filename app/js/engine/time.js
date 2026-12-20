// Pantheon engine: days, weeks and units of time, kept in one place (pure functions, no file or network access).
// What it is for: every engine file and page that needs a day's key, the game's daily or weekly reset or a length of
// time in milliseconds asks here instead of writing its own. It sends nothing and reads nothing.
// Units (normalise, 2026-12-19): a stored time is unix milliseconds; a duration is milliseconds unless its field's name
// says otherwise (`...Sec`, `...Min`). A source that writes seconds (AlecaFrame's booster ExpiryDate, DE's cooldowns)
// is converted where it is read, with fromSeconds, never guessed from the number's size.
// What it refuses: a time that is not a finite number a Date can hold gives null (keys, the ISO week, fromSeconds) or
// 0 (starts), never "Invalid Date" or NaN.
// The game's resets are 00:00 UTC daily and Monday 00:00 UTC weekly (the WARFRAME Wiki's Reset page). A player's own
// day (stats, the year in review, the explorer) is their PC's local day.
'use strict';

(function (global) {
  const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, WEEK = 7 * DAY;
  const ms = { SECOND, MINUTE, HOUR, DAY, WEEK };
  // A time Pantheon can work with: a finite number of milliseconds a Date can hold (+-8.64e15), else null. (Infinity,
  // 1e308 or a word gave "NaN-NaN-NaN" keys and NaN starts before the malformed-input tests.)
  const T = t => { if (t === null || t === '' || typeof t === 'boolean' || typeof t === 'object' && !(t instanceof Number) && !(t instanceof Date)) return null; const n = Number(t); return Number.isFinite(n) && Math.abs(n) <= 8.64e15 ? n : null; };
  const ok = t => T(t) !== null;
  const or0 = t => { const n = T(t); return n === null ? 0 : n; };
  const pad = n => String(n).padStart(2, '0');

  // The local day's key, "2026-12-17", or null.
  function localDay(t) { if (!ok(t)) return null; const d = new Date(T(t)); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  // The start (00:00 local) of the local day holding t.
  function localDayStart(t) { const d = new Date(or0(t)); d.setHours(0, 0, 0, 0); return d.getTime(); }
  // A local day's key back to its start (00:00 local), or null for a key that is not one.
  function localDayOf(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
  }
  // The key of the local day after `key` (a day that is 23 or 25 hours long is still one day).
  function nextLocalDay(key) { const t = localDayOf(key); if (t == null) return null; const d = new Date(t); d.setDate(d.getDate() + 1); return localDay(d.getTime()); }
  // The local ISO week, "2026-W48" (weeks start on Monday; week 1 holds the year's first Thursday).
  function localIsoWeek(t) {
    if (!ok(t)) return null;
    const d = new Date(T(t)); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const y = d.getFullYear(), first = new Date(y, 0, 4);
    return y + '-W' + pad(1 + Math.round(((d - first) / DAY - 3 + ((first.getDay() + 6) % 7)) / 7));
  }

  // The UTC day's key, "2026-12-17", or null; its start, and the next daily reset after t.
  function utcDay(t) { if (!ok(t)) return null; const d = new Date(T(t)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function utcDayStart(t) { return Math.floor(or0(t) / DAY) * DAY; }
  function nextUtcDay(t) { return utcDayStart(t) + DAY; }
  // Monday 00:00 UTC of the week holding t (1 January 1970 was a Thursday), and the next weekly reset after t.
  function weekStart(t) { const d = Math.floor(or0(t) / DAY); return (d - (((d - 4) % 7) + 7) % 7) * DAY; }
  function nextWeekStart(t) { return weekStart(t) + WEEK; }

  // A number of seconds (a source that writes seconds) as milliseconds; null when it is not a number.
  function fromSeconds(s) { const n = typeof s === 'number' || typeof s === 'string' ? Number(s) : NaN; return s === '' || !Number.isFinite(n) ? null : T(Math.round(n * SECOND)); }

  const api = { ms, SECOND, MINUTE, HOUR, DAY, WEEK, localDay, localDayStart, localDayOf, nextLocalDay, localIsoWeek, utcDay, utcDayStart, nextUtcDay, weekStart, nextWeekStart, fromSeconds };
  global.PantheonTime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
