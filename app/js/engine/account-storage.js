// Pantheon: what the page keeps in this browser for one account (data convergence step 2d, 2026-12-19).
//
// What it is for: the page's own memory of one player's things (the Guided path's answers, Focus plans, the Foundry
// and relics marked seen, Athena's times, Hephaestus's loadout, Operator, Railjack and slot polarities) is kept under
// each account's own name, so two accounts on one PC never share it and an account switch shows the other's. Names:
// the old name followed by ':<account key>' (pantheon.focusPlans:<key>). With no account known yet, the old name.
//
// The move, once: the first account this browser is told of gets what was kept under the old names. Each old value
// is copied to 'pantheon.backup.<old name>' first, then moved; a value the account already has is kept (the old one
// stays in the backup until the next start that reads the new names, which removes the backups). 'pantheon.accountKeysMoved' records that it was done. The last account told of is kept
// ('pantheon.accountKey'), so a page opened before the accounts are asked reads the right names.
//
// Pages ask name(base) for the name to read and write, and onSwitch(fn) to be told when the account changes (to forget
// what they hold in memory). main.js tells it the account chosen (use) after each /api/accounts.
// Uses only the storage it is given (this browser's by default); sends nothing.
'use strict';

(function (global) {
  const BASES = ['pantheon.guidedAnswers', 'pantheon.focusPlans', 'pantheon.foundrySeen', 'pantheon.relicsSeenAt', 'pantheon.athena.times',
    'pantheon.loadout', 'pantheon.operator', 'pantheon.railjack', 'pantheon.slotPolarities', 'pantheon.tradeList'];
  const MOVED = 'pantheon.accountKeysMoved', LAST = 'pantheon.accountKey', BACKUP = 'pantheon.backup.';
  const KEY_RE = /^[0-9a-f]{64}$/;

  // One keeper over a storage (an object with getItem, setItem and removeItem; by default this browser's own). The
  // page uses the one made below; tests make their own over a made-up storage.
  function create(given) {
    let key = '', started = false, movedNow = false, cleaned = false;
    const listeners = [];
    function storage() {
      if (given) return given;
      try { return global.localStorage || null; } catch (e) { return null; }
    }
    function read(n) { const s = storage(); try { return s ? s.getItem(n) : null; } catch (e) { return null; } }
    function write(n, value) { const s = storage(); try { if (s) s.setItem(n, value); return true; } catch (e) { return false; } }
    function drop(n) { const s = storage(); try { if (s) s.removeItem(n); } catch (e) { /* nothing kept */ } }
    function start() {
      if (started) return;
      started = true;
      const last = read(LAST);
      if (last && KEY_RE.test(last)) key = last;
    }
    // The name a page reads and writes for one of BASES (any other name is given back as it is).
    function name(base) {
      start();
      return key && BASES.indexOf(base) >= 0 ? base + ':' + key : base;
    }
    // The old names' values moved to this account, once for the browser. Returns the names moved.
    function moveOnce(k) {
      if (movedNow) return [];
      const did = read(MOVED);
      if (did) { try { const d = JSON.parse(did); if (!d.left || d.key !== k) return []; } catch (e) { return []; } }   // left: this account's rest, below
      const moved = [];
      let left = false;
      for (const b of BASES) {
        const old = read(b);
        if (old == null) continue;
        write(BACKUP + b, old);
        // (2026-12-27, code review) With this browser's storage full nothing could be written, and the old value was removed
        // all the same. It stays now, without the backup that took the room, and is moved to the same account at a later start.
        if (read(b + ':' + k) == null && !write(b + ':' + k, old)) {
          drop(BACKUP + b);
          if (!write(b + ':' + k, old)) { left = true; continue; }
        }
        drop(b);
        moved.push(b);
      }
      write(MOVED, JSON.stringify(Object.assign({ at: Date.now(), key: k, moved }, left ? { left } : {})));
      movedNow = true;
      return moved;
    }
    // (2026-12-19, review) The backups go at the next start that reads the new names (a page opened after the one
    // that moved them, told an account): they doubled what this browser keeps. Returns how many went.
    function dropBackups() {
      let n = 0;
      for (const b of BASES) if (read(BACKUP + b) != null) { drop(BACKUP + b); n++; }
      return n;
    }
    // The account chosen now ('' or null: none). Moves the old names once, remembers it, and tells the pages when it
    // changed. Returns true when it changed.
    function use(k) {
      start();
      const next = typeof k === 'string' && KEY_RE.test(k) ? k : '';
      if (next) moveOnce(next);
      if (next && !movedNow && !cleaned) { cleaned = true; dropBackups(); }
      if (next === key) return false;
      const was = key;
      key = next;
      if (next) write(LAST, next);
      for (const fn of listeners.slice()) { try { fn(next, was); } catch (e) { /* one page's trouble is its own */ } }
      return true;
    }
    function onSwitch(fn) { if (typeof fn === 'function') listeners.push(fn); }
    function current() { start(); return key; }
    return { BASES, MOVED, LAST, BACKUP, name, use, onSwitch, current, moveOnce, dropBackups };
  }

  const page = create(null);
  page.create = create;
  global.PantheonAccountStorage = page;
})(typeof window !== 'undefined' ? window : globalThis);
