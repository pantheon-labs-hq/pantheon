// A read that failed is not an empty list. This check reads the page's own code (app/js) and stops at every place where
// a question to the helper (/api/...) that fails leaves an empty list or object behind, unless the place is named below
// with the reason why that is right. From the review of 2026-12-27: a missed answer was taken for "there is none", and
// then shown, saved over the real thing or used for advice. What to do instead: keep what is there, say that it could
// not be read (readFailed in main.js) and read it again (readDone); null or false for "not known" passes.
// Reads only the repository, sends nothing. Run: node tests/js/failed-reads.node.js   (exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path');

// file: { what is left empty: why that is right }
const RIGHT = {
  'ganesha.js': { ganeshaGoals: 'ganeshaGoalsUnread says so: nothing is saved or advised from it, and it is read again' },
  'hephaestus.js': { forgeHits: 'pictures of our own trainer, shown and never saved', forgeArsenal: 'the same' },
  'huginn.js': { heads: 'an opened post stands without its place in the list, which is asked for again with the next one' },
  'kairos.js': { kairosState: 'kairosStateUnread says so: nothing is saved from it' },
  'seshat.js': { seshatHistory: 'the page says that it could not be read (readFailed), and it is read again' },
  'social.js': { kept: 'a friend\'s file is then taken in once more, which changes nothing' },
  'spiral-forecast.js': { sfSeen: 'only marks the offers you have seen on a forecast that stands without them' }
};
const EMPTY = /([\w.]+)\s*=\s*(?:\[\]|\{\}|new Map\(\)|new Set\(\))|\(\{[^{}]*:\s*(?:\[\]|\{\})[^{}]*\}\)|^\s*(?:\[\]|\(\{\}\))/g;

// The body that starts at i: a block's, or an arrow's one expression (as far as its closing bracket).
function bodyAt(s, i, block) {
  let depth = block ? 1 : 0, out = '';
  for (; i < s.length; i++) {
    const c = s[i];
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) { depth--; if (depth < (block ? 1 : 0)) break; }
    if (!block && depth === 0 && (c === ',' || c === ';')) break;
    out += c;
  }
  return out;
}
// What the catch at m belongs to: the try block before it, or the call the .catch hangs on.
function askedBefore(s, at) {
  let i = at - 1;
  while (/\s/.test(s[i])) i--;
  let depth = 0, end = i;
  for (; i >= 0; i--) {
    const c = s[i];
    if (')]}'.includes(c)) depth++;
    else if ('([{'.includes(c)) { depth--; if (depth <= 0 && c === '{' ) break; if (depth < 0) break; }
    else if (depth === 0 && c === ';') break;
  }
  return s.slice(Math.max(0, i), end + 1);
}
// The .then( whose second function starts at i, or 0.
function thenOf(s, i) {
  let depth = 0;
  for (i--; i >= 0; i--) {
    if (')]}'.includes(s[i])) depth++;
    else if ('([{'.includes(s[i]) && --depth < 0) return s[i] === '(' && s.slice(i - 5, i) === '.then' ? i - 5 : 0;
  }
  return 0;
}
function places(src) {
  const s = src.replace(/\r/g, ''), out = [], re = /\bcatch\s*(?:\(\w*\)\s*)?\{|\.catch\(\s*(?:\(\w*\)|\w+)\s*=>\s*(\{)?|,\s*(?:\(\)|\w+)\s*=>\s*(?=\[\]\)|\(\{)/g;
  for (let m; (m = re.exec(s));) {
    if (m[0][0] === ',' && !thenOf(s, m.index)) continue;   // the second function of a .then only
    const arrow = !/^catch/.test(m[0]), block = !arrow || !!m[1], body = bodyAt(s, re.lastIndex, block), before = askedBefore(s, m[0][0] === ',' ? thenOf(s, m.index) : m.index);
    if (!/['"`]\/api\//.test(before)) continue;
    for (const hit of body.matchAll(EMPTY)) {
      const name = hit[1] || (/^\s*\[\]/.test(hit[0]) ? '[]' : hit[0].replace(/\s+/g, ' ').trim());
      out.push({ name, line: s.slice(0, m.index).split('\n').length, asks: (before.match(/['"`]\/api\/[^'"`?]*/g) || []).pop().slice(1) });
    }
  }
  return out;
}

const bad = [];
const expect = (name, code, n) => { const got = places(code); if (got.length !== n) bad.push('the check itself: ' + name + ' gives ' + got.length + ', not ' + n); };
expect('a list left empty', "try { list = (await api('/api/x')).rows; } catch (e) { list = []; }", 1);
expect('the same in a promise', "api('/api/x').then(r => { rows = r; }).catch(() => { rows = {}; });", 1);
expect('an empty answer made up', "const a = await api('/api/x').catch(() => ({ rows: [] }));", 1);
expect('an empty list as the second way', "api('/api/x').then(v => v, () => [])", 1);
expect('not known is said', "try { list = (await api('/api/x')).rows; } catch (e) { list = null; }", 0);
expect('not the helper\'s', "try { list = JSON.parse(localStorage.getItem('x')); } catch (e) { list = []; }", 0);
expect('kept as it was', "try { list = (await api('/api/x')).rows; } catch (e) { list = list || []; }", 0);

const dir = path.join(__dirname, '..', '..', 'app', 'js'), used = new Set();
let n = 0;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js')).sort()) {
  for (const p of places(fs.readFileSync(path.join(dir, f), 'utf8'))) {
    n++;
    if (RIGHT[f] && RIGHT[f][p.name]) { used.add(f + ' ' + p.name); continue; }
    bad.push('app/js/' + f + ':' + p.line + ' leaves "' + p.name + '" empty when ' + p.asks + ' fails');
  }
}
for (const [f, names] of Object.entries(RIGHT)) for (const name of Object.keys(names)) if (!used.has(f + ' ' + name)) bad.push('named here but not in the code any more: ' + f + ' ' + name);
for (const b of bad) console.log('FAIL ' + b);
console.log('failed reads: ' + n + ' places looked at, ' + bad.length + ' to look into');
process.exit(bad.length ? 1 : 0);
