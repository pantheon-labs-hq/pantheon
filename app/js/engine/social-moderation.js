// Pantheon engine: the relay moderator's queue and actions (piece 6, moderation; asked through the lead session on
// 2026-12-22, on the owner's word: "the queue by lane (child safety first) and age ... warn, limit, ban, unban and
// resolve through the existing /v1/admin actions, each with its statement of reasons and a confirmation"). The relay's
// side: src/routes/reports.ts (POST /v1/admin/reports, actions, warn, limit, ban, unban, resolve) and src/auth.ts
// (X-Pnth-Admin). No DOM, no storage, no network: moderation.js asks the relay and shows this.
//   adminHeader: the X-Pnth-Admin signature over the bytes the relay checks (PNADM1), made with the moderator's key
//     (an Ed25519 PKCS#8 key as one base64url line, what the relay's tools/make-key.mjs writes). The key is imported
//     for this one signature and dropped; nothing here keeps it.
//   queue: the open reports by lane (child safety, then threats and personal information, then the rest), oldest first.
//   noticeFor / actionBody: the statement of reasons each action sends the player, and the body the relay takes.
(function (global) {
  'use strict';

  const subtle = () => (global.crypto || globalThis.crypto).subtle;
  const utf8 = s => new TextEncoder().encode(String(s));
  const u32 = n => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
  const lp = b => concat([u32(b.length), b]);
  const b64u = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromB64u = s => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(t + '==='.slice((t.length + 3) % 4)); return Uint8Array.from(bin, c => c.charCodeAt(0)); };

  // The key file's text: one base64url line, 48 bytes, Ed25519's PKCS#8 header then the 32-byte seed.
  const PKCS8_PREFIX = '302e020100300506032b657004220420';
  function keyBytes(text) {
    const t = String(text || '').trim();
    if (!/^[A-Za-z0-9_-]{64}$/.test(t)) return null;
    const b = fromB64u(t);
    if (b.length !== 48 || Array.from(b.slice(0, 16), x => x.toString(16).padStart(2, '0')).join('') !== PKCS8_PREFIX) return null;
    return b;
  }

  // The bytes the relay checks (src/auth.ts authBytes, domain PNADM1): the method, the path with its query, the time,
  // the nonce, the body's SHA-256, the host and the public key, each with its length.
  async function adminBytes(method, path, ms, nonce, body, host, pub) {
    const hash = new Uint8Array(await subtle().digest('SHA-256', body));
    return concat([utf8('PNADM1'), lp(utf8(String(method).toUpperCase())), lp(utf8(path)), lp(utf8(String(Math.trunc(ms)))), lp(nonce), lp(hash),
      lp(utf8(String(host).toLowerCase())), lp(pub)]);
  }

  // The X-Pnth-Admin header: "1.<public key>.<ms>.<nonce>.<signature>". o: { keyText, method, path, body (text),
  // host, now, nonce (16 bytes; random when left out) }. { ok, pub, header } or { ok: false, error }.
  async function adminHeader(o) {
    const raw = keyBytes(o && o.keyText);
    if (!raw) return { ok: false, error: 'That is not a moderator key file (an Ed25519 key, as the relay\'s make-key.mjs writes it).' };
    let pubKey, signKey;
    try {
      // Imported once to learn its public half (the relay names the key by it), and once more, not extractable, to sign.
      const open = await subtle().importKey('pkcs8', raw, { name: 'Ed25519' }, true, ['sign']);
      pubKey = (await subtle().exportKey('jwk', open)).x;
      signKey = await subtle().importKey('pkcs8', raw, { name: 'Ed25519' }, false, ['sign']);
    } catch (e) { return { ok: false, error: 'This PC could not use the key (Ed25519): ' + ((e && e.message) || e) + '.' }; } finally { raw.fill(0); }
    const nonce = o.nonce || (global.crypto || globalThis.crypto).getRandomValues(new Uint8Array(16));
    const ms = Math.trunc(Number(o.now) || Date.now());
    const bytes = await adminBytes(o.method || 'POST', o.path, ms, nonce, utf8(o.body || ''), o.host, fromB64u(pubKey));
    const sig = new Uint8Array(await subtle().sign({ name: 'Ed25519' }, signKey, bytes));
    return { ok: true, pub: pubKey, header: ['1', pubKey, String(ms), b64u(nonce), b64u(sig)].join('.') };
  }

  // ---- the queue ----
  const LANES = [
    { id: 'child', label: 'Child safety', first: 'Follow the child-safety procedure before you act: report to NCMEC first (report.cybertip.org), and close the report only after you have.' },
    { id: 'urgent', label: 'Threats and personal information', first: '' },
    { id: 'normal', label: 'Everything else', first: '' }];
  const REASONS = { harassment: 'Harassment or hate', sexual: 'Sexual content', threats: 'Threats', spam: 'Spam or a scam', impersonation: 'Pretending to be someone else',
    rmt: 'Real-money trading or account selling', cheating: 'Cheats or exploits offered', personal_info: 'Personal information about someone', child_safety: 'Child safety', other: 'Something else' };
  const laneOf = r => (r === 'child_safety' ? 'child' : r === 'threats' || r === 'personal_info' ? 'urgent' : 'normal');

  // The report's note as Pantheon 0.1.91 writes it (engine/social-report.js): 'About a friend request. It said: "...".
  // The reporter's words.' Split into what was reported, what it said and the reporter's own words.
  function readNote(note) {
    const t = String(note || '');
    const m = /^About (a friend request|a squad post|a friend|a player)\.\s*(?:It said: "([\s\S]*?)"\.\s*)?([\s\S]*)$/.exec(t);
    if (!m) return { what: '', said: '', own: t };
    return { what: m[1], said: m[2] || '', own: m[3] || '' };
  }
  function readRecord(text) {
    if (!text) return null;
    try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
  }
  const FP = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

  // One report as the relay sent it (a reports row with target_made, by_made, target_actions), for the page.
  function shapeReport(r, now) {
    const x = r || {}, n = readNote(x.note), rec = readRecord(x.record);
    return {
      id: Number(x.id) || 0, reason: String(x.reason || ''), reasonLabel: REASONS[x.reason] || String(x.reason || 'Unknown'), lane: x.lane || laneOf(x.reason),
      at: Number(x.t) || 0, age: Math.max(0, now - (Number(x.t) || now)), target: FP(x.target) ? x.target : '', by: FP(x.by_fp) ? x.by_fp : '',
      targetAge: x.target_made ? Math.max(0, now - Number(x.target_made)) : null, byAge: x.by_made ? Math.max(0, now - Number(x.by_made)) : null,
      targetGone: !x.target_made, pastActions: Number(x.target_actions) || 0, weight: x.weight === null || x.weight === undefined ? null : Number(x.weight),
      what: n.what, said: n.said, own: n.own, note: String(x.note || ''), record: rec, sealed: !!x.evidence, state: String(x.state || 'open')
    };
  }
  // The open reports in lanes, each lane oldest first. { lanes: [{ id, label, first, items }], count }.
  function queue(reports, now) {
    const items = (Array.isArray(reports) ? reports : []).map(r => shapeReport(r, now)).filter(r => r.id > 0);
    const lanes = LANES.map(l => Object.assign({}, l, { items: items.filter(r => r.lane === l.id).sort((a, b) => a.at - b.at || a.id - b.id) }));
    return { lanes, count: items.length };
  }
  // A time span in words: "3 minutes", "5 hours", "2 days".
  function span(ms) {
    const m = Math.round((Number(ms) || 0) / 60000);
    if (m < 60) return m <= 1 ? '1 minute' : m + ' minutes';
    const h = Math.round(m / 60); if (h < 48) return h === 1 ? '1 hour' : h + ' hours';
    const d = Math.round(h / 24); return d === 1 ? '1 day' : d + ' days';
  }
  // What the relay's record says about the sender, in words.
  function recordText(rec) {
    if (!rec) return 'Not recorded: the relay has no record that this key sent it (the report named no message, it did not go through this relay, or it is older than 30 days).';
    return 'The relay\'s record: this key sent it' + (rec.from === 'feed' ? ' (a status in its feed)' : '') + '.';
  }

  // ---- actions and their statements of reasons ----
  const RULES = [
    { id: 'rule1', label: 'Rule 1: be decent (no harassment, hate, threats or slurs)' },
    { id: 'rule2', label: 'Rule 2: no sexual content, nothing that puts children at risk' },
    { id: 'rule3', label: 'Rule 3: no scams, real-money trading, cheats or exploits' },
    { id: 'rule4', label: 'Rule 4: no one else\'s personal information, no pretending to be someone else' },
    { id: 'rule5', label: 'Rule 5: keep it about Warframe and friends; no spam' },
    { id: 'age', label: 'The age rule: players must be 13 or older' }];
  const RULE_FOR_REASON = { harassment: 'rule1', threats: 'rule1', sexual: 'rule2', child_safety: 'rule2', spam: 'rule5', rmt: 'rule3', cheating: 'rule3', personal_info: 'rule4', impersonation: 'rule4', other: 'rule1' };
  const ruleLabel = id => (RULES.find(r => r.id === id) || RULES[0]).label;
  // The short rule name the relay keeps as "reason" (and the player's notice shows).
  const ruleShort = id => ({ rule1: 'Rule 1 (be decent)', rule2: 'Rule 2 (nothing that puts children at risk)', rule3: 'Rule 3 (no scams, real-money trading or cheats)',
    rule4: 'Rule 4 (no personal information, no pretending)', rule5: 'Rule 5 (no spam)', age: 'The age rule (13 or older)' }[id] || 'Rule 1 (be decent)');

  // The actions this page offers. days: 0 = for good (ban only). A warning lasts 90 days on the relay.
  const ACTIONS = {
    warn: { label: 'Warn', verb: 'Warn this key', days: null },
    limit7: { action: 'limit', label: 'Limit for 7 days', verb: 'Limit this key for 7 days', days: 7 },
    ban7: { action: 'ban', label: 'Ban for 7 days', verb: 'Ban this key for 7 days', days: 7 },
    ban30: { action: 'ban', label: 'Ban for 30 days', verb: 'Ban this key for 30 days', days: 30 },
    banForGood: { action: 'ban', label: 'Ban for good', verb: 'Ban this key for good', days: 0 },
    unban: { label: 'Lift a ban or limit', verb: 'Lift this key\'s ban, limit or warning', days: null }
  };
  const RESOLVE = {
    actioned: { label: 'Close: acted on', verb: 'Close this report as acted on' },
    dismissed: { label: 'Close: nothing to do', verb: 'Close this report: nothing breaks the rules' },
    abuse: { label: 'Close: abuse of reports', verb: 'Close this report as an abuse of reports' }
  };

  // The statement of reasons the player gets (what, which rule, how long, how to appeal), as the terms promise. The
  // moderator may change it before sending. It never says that anyone else was told.
  function noticeFor(kind, o) {
    const x = o || {}, a = ACTIONS[kind];
    if (!a) return '';
    const rule = ruleShort(x.rule), appeal = x.appeal ? ' To ask about this decision, write to ' + x.appeal + '.' : '';
    if (kind === 'warn') return 'This is a warning for breaking ' + rule + ' of the Pantheon friends rules. Nothing else changes now; a warning lasts 90 days. If it happens again, the next step is a limit.' + appeal;
    if (kind === 'limit7') return 'Your identity is limited for 7 days for breaking ' + rule + ' of the Pantheon friends rules: your friend requests wait in the "Filtered" list of the players you send them to. It ends by itself after 7 days.' + appeal;
    if (kind === 'ban7' || kind === 'ban30') return 'Your identity is banned from the relay for ' + a.days + ' days for breaking ' + rule + ' of the Pantheon friends rules: it cannot send, share or be found by name until then. It ends by itself.' + appeal;
    if (kind === 'banForGood') return 'Your identity is banned from the relay for good for breaking ' + rule + ' of the Pantheon friends rules: it cannot send, share or be found by name.' + appeal;
    if (kind === 'unban') return 'A ban, limit or warning on your identity has been lifted: you are in good standing again.' + appeal;
    return '';
  }

  // The body for POST /v1/admin/<action>. o: { fp, rule, notice, report }. { ok, action, body } or { ok: false, error }.
  function actionBody(kind, o) {
    const a = ACTIONS[kind], x = o || {};
    if (!a) return { ok: false, error: 'No such action.' };
    if (!FP(x.fp)) return { ok: false, error: 'No key to act on.' };
    const notice = String(x.notice || '').trim();
    if (!notice) return { ok: false, error: 'Write the statement of reasons the player gets.' };
    if (notice.length > 2000) return { ok: false, error: 'The statement of reasons is longer than 2,000 characters.' };
    const body = { fp: x.fp, reason: kind === 'unban' ? 'Lifted' : ruleShort(x.rule), notice };
    if (a.days !== null) body.days = a.days;
    if (Number.isSafeInteger(x.report) && x.report > 0) body.report = x.report;
    if (typeof x.req === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(x.req)) body.req = x.req;
    return { ok: true, action: a.action || kind, body };
  }
  // (2026-12-23) One request id per action window, sent with each press: a relay that has the action already (its first
  // answer was lost) answers again: true and sends the player no second notice. An older relay ignores it.
  function requestId(bytes) {
    const b = bytes || global.crypto.getRandomValues(new Uint8Array(16));
    let s = ''; for (const x of b) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // (2026-12-22) erase: a player known to be under 13. The relay bans the key for good and deletes everything else it
  // holds for it (keeping open reports); the key is named twice, as it cannot be undone. Admin keys only.
  function eraseBody(fp, report) {
    if (!FP(fp)) return { ok: false, error: 'No key to erase.' };
    const body = { fp, confirm: fp, reason: ruleShort('age') };
    if (Number.isSafeInteger(report) && report > 0) body.report = report;
    return { ok: true, body };
  }
  function resolveBody(state, report) {
    if (!RESOLVE[state]) return { ok: false, error: 'No such way to close a report.' };
    if (!Number.isSafeInteger(report) || report <= 0) return { ok: false, error: 'No report to close.' };
    return { ok: true, body: { report, state } };
  }

  // One key's past action (POST /v1/admin/actions), in words.
  function actionLine(a, when) {
    const x = a || {}, at = when || (t => new Date(Number(t)).toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
    const what = { warn: 'Warned', limit: 'Limited', ban: 'Banned', unban: 'Lifted' }[x.what] || String(x.what || '?');
    const until = x.until ? ' until ' + at(x.until) : (x.what === 'ban' ? ' for good' : '');
    return what + until + ', on ' + at(x.since) + (x.reason ? ': ' + String(x.reason).slice(0, 200) : '') + (x.by ? ' (by key ' + String(x.by).slice(0, 8) + ')' : '');
  }

  // Whether sealed evidence can be read: the relay names a report key in /v1/info (reportKey). Until it does, a report
  // carries no sealed evidence (Pantheon 0.1.91 sends none) and the moderator sees only the note and its words.
  function evidenceState(info) {
    const k = info && typeof info.reportKey === 'string' && /^[A-Za-z0-9_-]{43}$/.test(info.reportKey) ? info.reportKey : '';
    return k ? { on: true, text: 'The relay has a report key: reports can carry sealed evidence for moderators (opening it here is a later step).' }
      : { on: false, text: 'Sealed evidence is off: the relay has no report key (REPORT_KEY in wrangler.jsonc is empty), so a report carries only the reason, the note and the reported words. To turn it on: make an X25519 key pair for the moderators, keep its private half with your moderator key (never in a repository), put the public half in REPORT_KEY and deploy. Pantheon would then seal a reported message\'s key to it when the reporter chooses "Show this to the moderator" (not built yet: a later step).' };
  }

  const api = { LANES, REASONS, RULES, RULE_FOR_REASON, ACTIONS, RESOLVE, keyBytes, adminBytes, adminHeader, readNote, shapeReport, queue, span, recordText,
    ruleLabel, ruleShort, noticeFor, actionBody, requestId, eraseBody, resolveBody, actionLine, evidenceState, laneOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonModeration = api;
})(typeof window !== 'undefined' ? window : globalThis);
