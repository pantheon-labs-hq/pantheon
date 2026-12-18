// (Bug hunt 2026-12-17) The page code read as text, for two mistakes that put stray words on a page:
//  - a list given to el() as one child, as in el('p', {}, cond ? [a, b] : null): el() writes the list out as
//    "[object HTMLElement],..." (BH-003). A list goes in spread: ...(cond ? [a, b] : []).
//  - null or undefined given to the browser's own append(), prepend() or replaceChildren(), as in
//    x.append(a, cond ? b : null): unlike el(), they write it out as "null" (BH-004, BH-005).
// Every script index.html loads from /js/ is read (the page's own files, not the engines, which build no page).
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : null; };

  // The top-level arguments of the call whose "(" is at open, with strings, template strings, comments and regular
  // expressions stepped over. Returns { args, end } or null when the call does not close.
  function callArgs(src, open) {
    const args = []; let depth = 0, from = open + 1, i = open + 1;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '"' || c === "'" || c === '`') {
        for (i++; i < src.length && src[i] !== c; i++) { if (src[i] === '\\') i++; else if (c === '`' && src[i] === '$' && src[i + 1] === '{') { let d = 1; for (i += 2; i < src.length && d; i++) { if (src[i] === '{') d++; else if (src[i] === '}') d--; } i--; } }
        continue;
      }
      if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) return null; continue; }
      if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; if (i <= 0) return null; continue; }
      if (c === '/' && /[(,=:[!&|?{};]\s*$/.test(src.slice(Math.max(0, i - 20), i))) {   // a regular expression
        for (i++; i < src.length && src[i] !== '/'; i++) { if (src[i] === '\\') i++; else if (src[i] === '[') { for (i++; i < src.length && src[i] !== ']'; i++) if (src[i] === '\\') i++; } }
        continue;
      }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') { if (depth === 0) { args.push(src.slice(from, i)); return { args, end: i }; } depth--; }
      else if (c === ',' && depth === 0) { args.push(src.slice(from, i)); from = i + 1; }
    }
    return null;
  }
  // The argument with everything inside brackets and strings blanked: what is left is its own top level.
  function topLevel(arg) {
    let out = '', depth = 0;
    for (let i = 0; i < arg.length; i++) {
      const c = arg[i];
      if (c === '"' || c === "'" || c === '`') { const q = c; out += ' '; for (i++; i < arg.length && arg[i] !== q; i++) { if (arg[i] === '\\') i++; } continue; }
      if (c === '(' || c === '[' || c === '{') { if (depth === 0) out += c; depth++; continue; }
      if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) out += c; continue; }
      out += depth ? ' ' : c;
    }
    return out.replace(/\s+/g, ' ').trim();
  }
  const lineOf = (src, at) => src.slice(0, at).split('\n').length;

  function scan(file, src) {
    const found = [];
    for (const m of src.matchAll(/(?<![\w.$])el\(|\.(append|prepend|replaceChildren)\(/g)) {
      const call = callArgs(src, m.index + m[0].length - 1);
      if (!call) continue;
      const isEl = m[0].startsWith('el(');
      call.args.forEach((a, n) => {
        if (isEl && n < 2) return;   // the tag and the attributes
        const t = topLevel(a);
        if (!t || t.startsWith('...')) return;
        // a list as one child: a list literal, or a choice that gives one
        if (/^\[\s*\]$|\?\s*\[\s*\]\s*:|:\s*\[\s*\]$/.test(t)) found.push(file + ':' + lineOf(src, m.index) + ' gives a list as one child');
        // null for the browser's own calls (el() leaves null, undefined and false out)
        else if (!isEl && (/:\s*(null|undefined)$/.test(t) || /\?\s*(null|undefined)\s*:/.test(t) || (/&&/.test(t) && !/\?/.test(t)))) found.push(file + ':' + lineOf(src, m.index) + ' may give ' + m[1] + '() a null');
      });
    }
    return found;
  }

  T('page code (bug hunt 2026-12-17): no list is given to el() as one child, and no null to append(), prepend() or replaceChildren()', () => {
    const index = read('/index.html');
    if (!index) return false;
    const files = [...index.matchAll(/<script src="(\/js\/[^"\/]+\.js)"/g)].map(m => m[1]);
    const found = [];
    for (const f of files) { const src = read(f); if (src == null) { found.push(f + ' could not be read'); continue; } found.push(...scan(f, src)); }
    // The scan itself: it finds both mistakes in made-up code, and passes the right way of writing them.
    const bad = scan('made-up', "el('p', {}, a ? [el('b', {}, 'x'), 'y'] : null); box.append(el('i'), b ? el('i') : null); box.append(c && el('i'));");
    const good = scan('made-up', "el('p', {}, ...(a ? [el('b', {}, 'x'), 'y'] : []), b ? el('i') : null); box.append(...[el('i'), b ? el('i') : null].filter(Boolean)); el('ul', {}, ...list.map(x => el('li', {}, x)));");
    if (found.length) throw new Error(found.slice(0, 6).join('; '));
    return files.length > 40 && bad.length === 3 && good.length === 0;
  });
})(window.PantheonTest);
