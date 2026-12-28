// Pantheon engine: Cephalon Metis without an AI model (2026-12-27, asked for the public build). Pure functions.
// Basic questions are answered by fixed rules: the question's words pick one of the kinds below, the thing it names is
// found among the game's own names, and the answer is put together from the same read-only lookups the local AI uses
// (PantheonCephalonTools.run). Nothing is guessed: a question no rule fits is said to be one Metis can't answer, with
// what it can. No AI, nothing sent anywhere, nothing changed (rule C7: no other feature needs a model).
//
// answer(question, ctx, opts) -> { question, answer, results: [{ name, args, result }] (what was looked up), known
//   (false: no rule fitted, or the name is not one), asks: [questions to offer as buttons], go: { page, tab, label } or
//   null (the page that shows more), understood: { id, name, more } or null (for a follow-up), check, seconds, model }.
// opts: { before: the last answer's `understood` ("and its Prime?"), about: the card "Ask about this" was pressed on }.
// ctx: the lookups' context (engine/cephalon-tools.js), and where the page has them:
//   countOf(name) -> how many the account holds, or null when that can't be told;
//   waysFor(name) -> { lines: [sentence], made (it is built in the Foundry), parts: [name] } or null;
//   recipeFor(name) -> { credits, seconds, makes, parts: [{ name, count, have }] } or null;
//   relic(name) -> { name, rewards: [{ name, rarity }] } or null; damageTypes: { type: { Positives, Negatives } };
//   enemyFaction(name) -> { name, faction } or null; worldRows(tab id) -> [{ text, detail, left, hard }];
//   baro: { here, items: [{ name }] } or null; teshin: { name, cost, currency } or null;
//   a shop's ware that comes and goes: turn ('baro', 'steelpath', ...) and now (true, false, or null: not known).
//   acts() -> { daily, weekly: [{ name, done, progress, required }], known (an account tells what is done) } or null;
//   what the questions about enemies, places, trading and quests need is listed in engine/metis-places.js.
// The list of kinds is KINDS; their order matters (the narrow ones first). WORDS explains words of the game that are no item. A test asks each of them in several ways:
// tests/js/metis-basic.tests.js.
'use strict';

(function (global) {
  const T = () => global.PantheonCephalonTools;
  const n0 = x => Math.round(Number(x) || 0).toLocaleString(PantheonFormat.locale());
  const word = (n, one, many) => PantheonFormat.word(n, one, many);
  // Words as compared: lower case, accents and apostrophes left out, everything else but letters and digits a space.
  const key = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019\u2018`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const andList = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const some = (list, n) => list.slice(0, n).join(', ') + (list.length > n ? ' and ' + n0(list.length - n) + ' more' : '');

  // ---------- The question, tidied ----------
  // Short forms written out, and the words around a question that say nothing taken off.
  const SHORT = [[/\bwhats\b/g, 'what is'], [/\bwheres\b/g, 'where is'], [/\bwhos\b/g, 'who is'], [/\bwhens\b/g, 'when is'], [/\bhows\b/g, 'how is'], [/\bwhich is\b/g, 'which is'],
    [/\bdont\b/g, 'do not'], [/\bdoesnt\b/g, 'does not'], [/\bisnt\b/g, 'is not'], [/\bcant\b/g, 'can not'], [/\bim\b/g, 'i am'], [/\bive\b/g, 'i have'], [/\bu\b/g, 'you'], [/\bur\b/g, 'your'],
    [/\bmr\b/g, 'mastery rank'], [/\bplat\b/g, 'platinum'], [/\bbp\b/g, 'blueprint'], [/\bcrit\b/g, 'critical'], [/\bfoma\b/g, 'forma'], [/\bdojo\b/g, 'clan dojo'], [/\bgonna\b/g, 'going to'], [/\bwanna\b/g, 'want to'], [/\bgotta\b/g, 'have to'],
    // (2026-12-27) How players type it.
    [/\b(tf|wtf|the hell|the heck|the fuck|exactly|actually|even|tho|though|lol|bro|dude|man|mate)\b/g, ' '], [/\bhwo\b/g, 'how'], [/\b(wat|wut|waht)\b/g, 'what'], [/\bwher\b/g, 'where'], [/\babt\b/g, 'about'], [/\bgimme\b/g, 'give me'], [/\b(how|where) 2 /g, '$1 to '],
    [/\bdmg\b/g, 'damage'], [/\bcritical$/g, 'critical chance'], [/\bcc$/g, 'critical chance'], [/\bcd$/g, 'critical damage'], [/\bsc$/g, 'status chance'], [/\breq\b/g, 'requirement'], [/\bmats\b/g, 'materials'], [/\bcreds\b/g, 'credits'], [/\b(my|much) (?:money|cash)\b/g, '$1 credits'], [/\brn\b/g, 'right now'], [/\bnw\b/g, 'nightwave'], [/\bsp\b/g, 'steel path'],
    [/\bexcal\b/g, 'excalibur'], [/\b(?:how big is the (?:mag|magazine|clip)|(?:mag|clip) size|(?:mag|clip) (?=(?:of|on|for)\b))/g, 'magazine size '], [/\bhow fast (?:does|do|is) (.+?) (?:shoot|fire)s?\b/g, 'fire rate of $1'], [/\bhow fast is (?!it\b)/g, 'sprint speed of ']];
  const LEAD = /^(ok|okay|hey|hi|hello|yo|so|well|um|please|pls|cephalon|metis|can you|could you|would you|will you|tell me|show me|let me know|do you know|i want to know|i would like to know|i am wondering|remind me|just|quick question|also|give me|sorry|but|check (?:if|whether)|any idea|i wonder|im looking for|i am looking for)\s+(?=\S)/;
  function tidy(question) {
    let q = key(question);
    for (const [re, to] of SHORT) q = q.replace(re, to);
    for (let i = 0; i < 6; i++) { const was = q; q = q.replace(LEAD, ''); if (q === was) break; }
    q = q.replace(/\s+/g, ' ').trim();
    // The question word at the end: "neurodes where", "tenet cycron how to get".
    q = q.replace(/^(.+?) (?:where|where from|where to (?:get|find|farm)(?: it)?|how to get(?: it)?|how do i get(?: it)?)$/, (m, of) => (/\b(what|who|which|when|where|how|do|is|can|does)\b/.test(of) ? m : 'where to get ' + of));
    q = q.replace(/^i need (?:some |more )?(?!to |help\b|you\b)(.+)$/, (m, of) => (/\b(what|who|which|when|where|how|do|is|can|does)\b/.test(of) ? of : 'where to get ' + of)).replace(/^(do|did|have) we /, '$1 i ').replace(/^i (have|own) (.+?)(?: (?:right|correct))?$/, 'do i $1 $2').replace(/^is (.+?) something i (?:own|have)$/, 'do i own $1').replace(/^(?:the )?(?:amount|number) of (.+?) (?:do )?i (?:own|have)$/, 'how many $1 do i have');
    // "The blueprint for Rhino" is Rhino's blueprint.
    q = q.replace(/\b(blueprint|neuroptics|chassis|systems|barrel|receiver|stock|blade|handle|set|parts) (?:for|of) (?:the |my |a )?(.+?)( do i (?:have|own))?$/, (m, part, of, end) => (/\b(from|on|in|worth|cost)\b/.test(of) ? m : of + ' ' + part + (end || '')));
    return q.replace(/\s+(please|pls|thanks|thank you|metis|cephalon)$/, '').trim();
  }

  const RELIC = /^((?:lith|meso|neo|axi|requiem) (?:[a-z]{1,2}\d{1,3}|i|ii|iii|iv))\b/;

  // ---------- Names ----------
  // The game's names by their words, once per list of items.
  const indexes = new WeakMap();
  function indexOf(ctx) {
    const items = (ctx && ctx.items) || [];
    let ix = indexes.get(items);
    if (!ix) {
      ix = { by: new Map(), longest: 1 };
      for (const it of items) { const k = key(it.name); if (!k) continue; if (!ix.by.has(k)) ix.by.set(k, it); ix.longest = Math.max(ix.longest, k.split(' ').length); }
      indexes.set(items, ix);
    }
    return ix;
  }
  // Names that are everyday words too: taken as the item only where a question has a place for a name, or alone.
  const EVERYDAY = new Set(('war rush reach flow stretch fury focus energy health armor shield shields range duration strength efficiency damage status credits credit platinum endo void relic relics mod mods weapon weapons ' +
    'warframe warframes rank standing goal goals reset sortie nightwave circuit foundry helminth build builds syndicate market shop shops page boost sprint speed magazine reload blind provoked vigor lore paris prime blueprint blueprints resource resources ' +
    'hush motus sweep shock heat cold toxin gas blast viral radiation corrosive magnetic electricity impact puncture slash companion companions pet kubrow kavat amp arcane arcanes ' +
    'dispatch guardian hunter medi scan search assault warrior trick quick ready target fast hands steel spare parts primary secondary melee drop drops price prices good best right left now today week').split(' '));
  const lookup = (ix, k) => ix.by.get(k) || (/s$/.test(k) ? ix.by.get(k.slice(0, -1)) : null) || null;
  // The items named anywhere in the words, longest name first where one holds another.
  function mentions(ctx, q) {
    const ix = indexOf(ctx), w = q.split(' ').filter(Boolean), out = [];
    for (let i = 0; i < w.length; i++) {
      for (let n = Math.min(ix.longest, w.length - i); n > 0; n--) {
        const k = w.slice(i, i + n).join(' ');
        if (n === 1 && (k.length < 3 || EVERYDAY.has(k) || EVERYDAY.has(k.replace(/s$/, '')))) continue;
        const it = lookup(ix, k);
        if (it) { if (!out.includes(it)) out.push(it); i += n - 1; break; }
      }
    }
    return out;
  }
  // How many letters apart two words are (a swap of neighbours counts once), or max + 1 when further than max.
  function apart(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let two = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i]; let least = i;
      for (let j = 1; j <= b.length; j++) {
        let d = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2] + 1);
        row.push(d); if (d < least) least = d;
      }
      if (least > max) return max + 1;
      two = one; one = row;
    }
    return one[b.length];
  }
  // The names a misspelt one may be, nearest first: [{ it, d }], only those as near as the nearest.
  function nearest(ctx, k) {
    const max = k.length < 4 ? 0 : k.length < 9 ? 1 : 2;
    if (!max) return [];
    let best = max, out = [];
    for (const [name, it] of indexOf(ctx).by) {
      const d = apart(k, name, best);
      if (d > best) continue;
      if (d < best) { best = d; out = []; }
      out.push({ it, d });
    }
    return out;
  }
  const ARTICLE = /^(the|a|an|my|some|any|another|more|new|one|your)\s+(?=\S)/;
  const TAIL = /\s+(right now|now|today|currently|at the moment|in the game|in game|in warframe|in pantheon|again|yet|already|anymore|warframe|frame|weapon|gun|mod|arcane|item|from|for|do|does|is|please)$/;
  const IT = /^(it|her|him|she|he|this|that|this one|that one|them|these|those|(this|that) (warframe|frame|weapon|item|mod|gun|build|thing|one|goal))$/;
  const ITS_PRIME = /^(its|the|his|her|their|that|this)?\s*prime( (one|version|variant))?$/;
  // What players call a few things for short, where the words alone would fit something else.
  const NICK = { trin: 'trinity', argon: 'argon crystal', argons: 'argon crystal', cell: 'orokin cell', cells: 'orokin cell', nitain: 'nitain extract', tellurium: 'tellurium', neurode: 'neurodes', traces: 'void traces', reactor: 'orokin reactor', catalyst: 'orokin catalyst' };
  const cased = s => s.replace(/\b[a-z]/g, c => c.toUpperCase());
  // What a question's place for a name holds: { name, item (or null), note (how it was read, when not as typed) }, or
  // { none: true, typed, near: [names] }. S: the state of this question (see answer()).
  function resolve(S, slot) {
    const ctx = S.ctx, ix = indexOf(ctx);
    let k = String(slot || '').trim();
    const said = k;
    // ("I want Nova, how do I get her": the thing named earlier in the same question.)
    if (IT.test(k) && !S.it) { const m = mentions(ctx, S.q || ''); if (m.length === 1) return named(ctx, m[0].name); }
    if (!k || IT.test(k)) return S.it ? named(ctx, S.it) : { none: true, typed: k, near: [], bare: true };
    if (ITS_PRIME.test(k) && S.it) k = key(S.it).replace(/ prime$/, '') + ' prime';
    for (let i = 0; i < 8; i++) {
      const hit = ix.by.get(k);
      if (hit) return { name: hit.name, item: hit, note: '' };
      const was = k; k = k.replace(ARTICLE, '').replace(TAIL, ''); if (k === was) break;
    }
    if (IT.test(k)) return S.it ? named(ctx, S.it) : { none: true, typed: k, near: [], bare: true };
    if (NICK[k] && ix.by.has(NICK[k])) k = NICK[k];
    const one = lookup(ix, k);
    if (one) return { name: one.name, item: one, note: '' };
    // A thing only the drop tables, the account or the relic list name (a Prime part, a relic, a blueprint).
    const known = [k, k + ' blueprint'].concat(k === 'credit' ? ['credits'] : []).map(cased).find(n => dropsOf(ctx, n).length || (ctx.relic && ctx.relic(n)));
    if (known) return { name: known, item: null, note: '' };
    const bare = k.replace(/ (blueprint|blueprints|set|parts?)$/, ''), nick = NICK[bare] || bare;
    if (bare !== k && lookup(ix, nick)) { const it = lookup(ix, nick); return { name: it.name, item: it, note: '' }; }
    const inside = mentions(ctx, k);
    // A misspelt long name before a shorter one inside it ("kuva brama" is not Kuva).
    if (inside.length && k.length > 8 && key(inside[0].name).length < k.length / 2) { const close = nearest(ctx, k); if (close.length === 1) return { name: close[0].it.name, item: close[0].it, note: 'I took "' + said + '" as ' + close[0].it.name + '. ' }; }
    if (inside.length) return { name: inside[0].name, item: inside[0], note: '' };
    if (!k) return { none: true, typed: said, near: [] };
    // Part of a name ("bramma"), then a misspelt one.
    const words = k.split(' '), hold = [];
    if (k.length > 2 && !EVERYDAY.has(k) && !/^(what|which|who|how|when|where|why|is|are|do|does|can|my|i)\b/.test(k)) for (const [name, it] of ix.by) if (words.every(w => (' ' + name).includes(' ' + w))) hold.push(it);
    // Whole words before the starts of longer ones.
    const whole = hold.filter(it => (' ' + key(it.name) + ' ').includes(' ' + k + ' ')); if (whole.length) hold.splice(0, hold.length, ...whole);
    // Of a plain thing its last word has to be named, or a first one long enough to be its own: "cells" is Orokin Cell, but "a lich" is not a Lich Token.
    const head = it => (' ' + key(it.name)).endsWith(' ' + k) || (' ' + key(it.name)).endsWith(' ' + k.replace(/s$/, '')) || (k.length > 4 && key(it.name).startsWith(k + ' ') && key(it.name).split(' ').length === 2);
    hold.splice(0, hold.length, ...hold.filter(it => /^(Warframe|Weapon|Mod|Arcane|Companion|Archwing|Necramech)$/.test(it.kind) || head(it)));
    hold.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name));
    const of = { weapon: 'Weapon', gun: 'Weapon', warframe: 'Warframe', frame: 'Warframe', mod: 'Mod', arcane: 'Arcane' }[(said.match(/ (weapon|gun|warframe|frame|mod|arcane)$/) || [])[1]];
    if (of) hold.splice(0, hold.length, ...hold.filter(it => it.kind === of));
    const gear = hold.filter(it => it.kind === 'Warframe' || it.kind === 'Weapon'), pick = hold.length === 1 ? hold[0] : gear.length === 1 ? gear[0] : null;
    if (pick) return { name: pick.name, item: pick, note: 'I took "' + said + '" as ' + pick.name + '. ' };
    if (hold.length) return { none: true, typed: said, near: (gear.length ? gear : hold).slice(0, 5).map(x => x.name), many: true };
    const near = EVERYDAY.has(k) || (bare !== k && bare.length < 5) ? [] : nearest(ctx, k);
    if (near.length === 1) return { name: near[0].it.name, item: near[0].it, note: 'I took "' + said + '" as ' + near[0].it.name + '. ' };
    return { none: true, typed: said, near: near.slice(0, 5).map(x => x.it.name) };
  }
  function named(ctx, name) { const it = lookup(indexOf(ctx), key(name)); return { name: it ? it.name : name, item: it, note: '' }; }
  function dropsOf(ctx, name) { try { return (ctx.dropsFor && ctx.dropsFor(name)) || []; } catch (e) { return []; } }

  // ---------- Putting an answer together ----------
  const say = (text, more) => Object.assign({ text }, more || {});
  const none = (text, more) => Object.assign({ text, known: false }, more || {});
  const go = (page, tab, label) => ({ page, tab: tab || '', label });
  // One lookup, kept for "What Pantheon looked up".
  function look(S, name, args) { const result = T().run(name, args || {}, S.ctx); S.results.push({ name, args: args || {}, result }); return result; }
  const words = r => (r && r.inWords) || [];
  const NO_ACCOUNT = { text: 'No account is loaded, so I can\'t see what is yours. Inventory shows the ways to load one.', go: go('muninn', 'overview', 'Open Inventory') };
  const needsAccount = S => (S.ctx.has && S.ctx.has.account ? null : NO_ACCOUNT);
  // The thing the question names, or the answer that says it is not known.
  function thing(S, slot, ask) {
    const r = resolve(S, slot);
    if (!r.none) { S.name = r.name; return r; }
    if (wordOf(r.typed)) return { answer: none(wordOf(r.typed) + ' Pantheon has no more on it than that.') };
    if (r.bare) return { answer: none('Which one do you mean? Ask again with its name.') };
    return { answer: none(r.near.length ? (r.many ? 'More than one thing has "' + r.typed + '" in its name. Which one do you mean?' : 'I don\'t know "' + r.typed + '". Did you mean one of these?')
      : 'I know no item named "' + r.typed + '". Check the spelling, or search for it in Look up.', { asks: r.near.map(ask || (n => 'What is ' + n + '?')), go: r.near.length ? null : go('mimir', '', 'Open Look up') }) };
  }
  const notKind = (r, what) => none(r.name + ' has no ' + what + ' that Pantheon knows of.', { asks: ['What is ' + r.name + '?'] });

  // ---------- The kinds of question ----------
  // One number of an item: [words in the question, the field in the lookup's result, how it is said].
  const FACTS = [
    ['critical (?:hit )?(?:chance|rate)', 'criticalChance', 'critical chance'], ['critical (?:damage|multiplier|multi)', 'criticalMultiplier', 'critical multiplier'], ['status(?: chance)?', 'statusChance', 'status chance'],
    ['fire rate|attack speed', 'fireRate', 'fire rate'], ['magazine(?: size)?|mag size|clip(?: size)?', 'magazine', 'magazine'], ['reload(?: time| speed)?', 'reloadSeconds', 'reload time'], ['damage', 'damage', 'damage a hit'],
    ['health|hp', 'health', 'health'], ['shields?', 'shield', 'shields'], ['armou?r', 'armor', 'armor'], ['energy', 'energy', 'energy'], ['sprint speed|speed', 'sprintSpeed', 'sprint speed']];
  function fact(S, p) {
    const r = thing(S, p.slot, n => 'What is the ' + p.more + ' of ' + n + '?'); if (r.answer) return r.answer;
    const f = FACTS.find(x => x[2] === p.more), i = Object.assign({}, look(S, 'get_item', { name: r.name })), entry = (r.item && r.item.entry) || {};
    // (The lookup gives these of Warframes only.) A companion's are in the same game data.
    if (f && r.item && r.item.kind === 'Companion' && /^(health|shield|armor)$/.test(f[1]) && i[f[1]] == null && Number(entry[f[1]]) > 0) { i[f[1]] = Number(entry[f[1]]); S.results.push({ name: 'companion', args: { name: r.name }, result: { found: true, inWords: [f[2] + ': ' + entry[f[1]]], source: 'DE\'s game data' } }); }
    if (!f || !i.found || i[f[1]] == null) return notKind(r, p.more);
    const v = typeof i[f[1]] === 'number' ? (i[f[1]]).toLocaleString(PantheonFormat.locale()) : i[f[1]], sec = f[1] === 'reloadSeconds' ? ' seconds' : '';
    return say(r.note + r.name + ' has ' + (f[1] === 'magazine' ? 'a magazine of ' + v : f[1] === 'damage' ? v + ' damage a hit' : /^(health|shield|armor|energy)$/.test(f[1]) ? v + ' ' + f[2] : 'a ' + f[2] + ' of ' + v + sec)
      + (i.kind === 'Warframe' || (r.item && r.item.kind === 'Companion') ? ' at rank 0.' : ' before mods.'));
  }
  function mastery(S, p) {
    const r = thing(S, p.slot, n => 'What Mastery Rank does ' + n + ' need?'); if (r.answer) return r.answer;
    const i = look(S, 'get_item', { name: r.name });
    if (i.masteryRankNeeded == null) return notKind(r, 'Mastery Rank requirement');
    const have = i.playerMasteryRank, need = i.masteryRankNeeded;
    const lead = p.more === 'use' && have != null ? (have >= need ? 'Yes. ' : 'No. ') : '';
    return say(r.note + lead + r.name + (need ? ' needs Mastery Rank ' + need : ' has no Mastery Rank requirement') + (have == null || !need ? '.' : have >= need ? ', and yours is ' + have + '.' : '. Yours is ' + have + ', so you are ' + (need - have) + ' short.'));
  }
  function own(S, p) {
    const no = needsAccount(S); if (no) return no;
    const r = thing(S, p.slot, n => 'Do I own ' + n + '?'); if (r.answer) return r.answer;
    if (partAsked(S, p.slot, r)) return held(S, r);
    const gear = r.item && r.item.kind !== 'Mod' && r.item.kind !== 'Resource' && r.item.kind !== 'Arcane';
    if (gear) return say(r.note + words(look(S, 'do_i_own', { name: r.name })).slice(0, 2).join(' '));
    return held(S, r);
  }
  // "Do I have the Rhino blueprint" is about the blueprint, not the Warframe: the part is counted, under its own name.
  function partAsked(S, slot, r) {
    const part = (String(slot).match(/ (blueprint|set|parts?)s?$/) || [])[1];
    if (!r.item || !part || key(r.name).includes(part)) return false;
    r.name = r.name + ' ' + cased(part); r.item = null; r.note = ''; S.name = r.name;
    return true;
  }
  function held(S, r) {
    let c = null;
    try { c = S.ctx.countOf ? S.ctx.countOf(r.name) : null; } catch (e) { c = null; }
    if (c == null) return none('Pantheon can\'t tell how many ' + r.name + ' you have.', { go: go('muninn', '', 'Open Inventory') });
    S.results.push({ name: 'count', args: { name: r.name }, result: { found: true, count: c, inWords: [r.name + ': ' + n0(c)], source: 'the account copy Pantheon holds' } });
    return say(r.note + (c > 0 ? 'Yes, you have ' + n0(c) + ' ' + r.name + '.' : 'You have no ' + r.name + '.').replace(/^Yes, y/, S.many ? 'Y' : 'Yes, y'));
  }
  function count(S, p) {
    S.many = true;
    const no = needsAccount(S); if (no) return no;
    const r = thing(S, p.slot, n => 'How many ' + n + ' do I have?'); if (r.answer) return r.answer;
    return !partAsked(S, p.slot, r) && r.item && /^(Warframe|Weapon|Companion|Archwing|Necramech)$/.test(r.item.kind) ? own(S, { slot: key(r.name) }) : held(S, r);
  }
  const PARTS = ['Blueprint', 'Neuroptics Blueprint', 'Chassis Blueprint', 'Systems Blueprint', 'Neuroptics', 'Chassis', 'Systems', 'Harness Blueprint', 'Wings Blueprint', 'Barrel', 'Barrel Blueprint', 'Receiver', 'Receiver Blueprint', 'Stock', 'Stock Blueprint', 'Blade', 'Blade Blueprint', 'Blades',
    'Handle', 'Hilt', 'Head', 'Link', 'Grip', 'String', 'Upper Limb', 'Lower Limb', 'Gauntlet', 'Boot', 'Stars', 'Pouch', 'Disc', 'Guard', 'Ornament', 'Chain', 'Carapace Blueprint', 'Cerebrum Blueprint', 'Carapace', 'Cerebrum'];
  // The drop tables' own words for the bounty towns.
  const whereOf = s => (s.relic ? s.relic + ' relic' : String(s.where).replace(/\s+/g, ' '));
  const place = s => whereOf(s) + (s.rotation ? ' (rotation ' + s.rotation + ')' : '') + (s.chance != null ? ', ' + Math.round(Number(s.chance) * 100) / 100 + '%' + (s.relic && /Intact/.test(s.where) ? ' (Intact)' : s.relic && /Radiant/.test(s.where) ? ' (Radiant)' : '') : '');
  // Each relic or place once: its likeliest line (a relic's Intact one, as it drops).
  function places(list) {
    const by = new Map();
    for (const s of list) {
      if (s.kind === 'Syndicate') continue;   // (told by the shop that sells it)
      const k = whereOf(s), was = by.get(k);
      if (!was || (s.relic ? /Intact/.test(s.where) : Number(s.chance) > Number(was.chance))) by.set(k, s);
    }
    return [...by.values()].sort((a, b) => (Number(b.chance) || 0) - (Number(a.chance) || 0));
  }
  // The parts of a thing the drop tables know: [{ name, list }].
  function partDrops(ctx, name) {
    const out = [];
    for (const p of PARTS) { const n = name + ' ' + p, list = places(dropsOf(ctx, n)); if (list.length && !out.some(o => o.name === n + ' Blueprint' || n === o.name + ' Blueprint')) out.push({ name: n, list }); }
    return out;
  }
  function where(S, p) {
    const r = thing(S, p.slot, n => 'Where do I get ' + n + '?'); if (r.answer) return r.answer;
    const ctx = S.ctx, out = [], from = p.more ? key(p.more) : '';
    let list = places(dropsOf(ctx, r.name));
    if (from && list.length) {
      const only = list.filter(s => key(s.where).includes(from.replace(/s$/, '')));
      if (only.length) out.push('Yes.');
      if (!only.length) out.push('The drop tables Pantheon holds have no ' + r.name + ' from "' + p.more + '".'); else list = only;
    }
    if (list.length) look(S, 'get_drops', { name: r.name });
    // A built thing's parts from one place: "does Fossa drop Rhino".
    if (from && !list.length) {
      const got = partDrops(ctx, r.name).map(x => ({ name: x.name, list: x.list.filter(s => key(s.where).includes(from)) })).filter(x => x.list.length);
      if (got.length) { look(S, 'get_drops', { name: got[0].name }); return say(r.note + 'Yes, its parts: ' + got.map(x => x.name.slice(r.name.length + 1).replace(/ Blueprint$/, '') + ' from ' + place(x.list[0])).join('; ') + '.'); }
      if (partDrops(ctx, r.name).length) out.push('The drop tables Pantheon holds have no part of ' + r.name + ' from "' + p.more + '".');
    }
    const open = list.filter(s => !s.vaulted), use = open.length ? open : list;
    if (list.length) out.push(r.name + ' can drop from ' + use.slice(0, 3).map(place).join('; ') + '.' + (use.length > 3 ? ' ' + n0(use.length - 3) + ' more ' + word(use.length - 3, 'place has it', 'places have it') + '; these are the likeliest.' : '') + (open.length ? '' : ' Every relic that holds it is vaulted, so none of them drops now.'));
    const i = r.item ? look(S, 'get_item', { name: r.name }) : {};
    for (const s of (i.soldBy && i.soldBy.length ? i.soldBy : shopsFor(S, r.name)).slice(0, 2)) out.push(sold(S, s.ware || i.name, s));
    let ways = null;
    try { ways = ctx.waysFor ? ctx.waysFor(r.name) : null; } catch (e) { ways = null; }
    const lines = ways ? (ways.lines || []).slice(0, 3) : [];
    if (lines.length) S.results.push({ name: 'ways', args: { name: r.name }, result: { found: true, inWords: lines, source: 'Pantheon\'s shop, recipe and drop tables' } });
    out.push(...lines.map(t => t.replace(/\.?$/, '.')));
    if (!lines.length && !out.length && i.howToGetIt) out.push(i.howToGetIt);
    // A thing that is built: where its parts drop, one place each.
    if (!list.length && r.item && r.item.kind !== 'Mod') {
      const parts = partDrops(ctx, r.name).slice(0, 6);
      if (parts.length) {
        const shut = parts.filter(x => x.list.every(s => s.vaulted)).length;
        out.push('Its parts: ' + parts.map(x => x.name.slice(r.name.length + 1).replace(/ Blueprint$/, '') + ' from ' + place(places(x.list).find(s => !s.vaulted) || places(x.list)[0])).join('; ') + '.' + (shut === parts.length ? ' All of those relics are vaulted, so none of them drops now.' : ''));
        S.results.push({ name: 'parts', args: { name: r.name }, result: { found: true, inWords: parts.map(x => x.name + ': ' + places(x.list).slice(0, 3).map(place).join('; ')), source: 'the drop tables Pantheon holds' } });
      }
    }
    if (!out.length) return none(r.note + 'Pantheon has no data on where ' + r.name + ' is got.', { go: go('sites', '', 'Open the wiki in Websites') });
    out[0] = out[0].replace(/^It (?=is|comes)/, r.name + ' ');
    return say(r.note + out.slice(0, 5).join(' '), { asks: ways && ways.made ? ['What does it take to build ' + r.name + '?'] : [] });
  }
  // One shop's offer, with the player's rank there when it matters.
  function sold(S, name, s) {
    const w = (S.ctx.shops || []).find(x => x.turn && x.shop === s.shop && (key(x.ware) === key(name) || key(x.ware) === key(name) + ' blueprint'));
    if (w && !w.now) {
      const price = w.cost != null ? ' for ' + n0(w.cost) + ' ' + (w.currency || '') : '';
      return w.turn === 'baro' ? 'Baro Ki\'Teer has brought it before' + price + ', but doesn\'t have it now.' : w.turn === 'steelpath' ? 'Teshin offers it' + price + ' in some weeks, not this one.' : s.shop + ' sells it' + price + ' at times, not always.';
    }
    return s.shop + ' sells ' + name + (s.cost != null ? ' for ' + n0(s.cost) + ' ' + (s.currency || '') : '') + (s.rankNeeded ? ', from rank ' + s.rankNeeded : '') + '.'
      + (s.playerRankThere != null && s.rankNeeded ? ' Your rank there is ' + s.playerRankThere + (s.playerRankIsHighEnough ? ', which is high enough.' : ', which is not high enough.') : '');
  }
  function sells(S, p) {
    const r = thing(S, p.slot, n => 'Who sells ' + n + '?'); if (r.answer) return r.answer;
    const i = r.item ? look(S, 'get_item', { name: r.name }) : {};
    const list = (i.soldBy && i.soldBy.length ? i.soldBy : shopsFor(S, r.name)).slice().sort((a, b) => (b.playerRankIsHighEnough === true) - (a.playerRankIsHighEnough === true));
    if (!list.length && p.cost && / Prime\b/.test(r.name)) return priced(S, r);
    if (!list.length) return where(S, p);
    // "Does Red Veil sell it": yes or no first, then who does.
    if (p.from) { const at = list.filter(s => oneName(s.shop) === oneName(p.from)); return say(r.note + (at.length ? 'Yes. ' : 'No, not ' + p.from + '. ') + (at.length ? at : list).slice(0, 3).map(s => sold(S, r.name, s)).join(' '), { go: go('ebisu', 'shops', 'Open Shops') }); }
    const can = list.some(s => s.playerRankIsHighEnough), ranked = list.every(s => s.playerRankThere != null && s.rankNeeded);
    return say(r.note + (p.more === 'can' && ranked ? (can ? 'Your rank is high enough. ' : 'Not yet. ') : '') + list.slice(0, 3).map(s => sold(S, s.ware || r.name, s)).concat(p.cost ? marketLine(S, r.name) || [] : []).join(' '), { go: go('ebisu', 'shops', 'Open Shops') });
  }
  // Whether a relic itself still drops: by the mark on its own lines in the drop tables.
  function relicVaulted(S, name) {
    let r = null, lines = [];
    try { r = S.ctx.relic ? S.ctx.relic(name) : null; } catch (e) { r = null; }
    for (const x of (r && r.rewards) || []) lines = lines.concat(dropsOf(S.ctx, x.name).filter(s => s.relic && key(s.relic) === key(name)));
    if (!lines.length) return none('Pantheon can\'t tell whether ' + name + ' is vaulted.', { asks: ['What does ' + name + ' hold?'] });
    S.name = name;
    S.results.push({ name: 'relics', args: { name }, result: { found: true, inWords: lines.slice(0, 1).map(place), source: 'the drop tables Pantheon holds' } });
    return say(lines[0].varzia ? 'Yes, but Varzia sells ' + name + ' right now.' : lines[0].vaulted ? 'Yes: ' + name + ' is vaulted, so it doesn\'t drop now.' : 'No: ' + name + ' still drops.');
  }
  function vaulted(S, p) {
    const own = String(p.slot).match(RELIC); if (own) return relicVaulted(S, cased(own[1]));
    const r = thing(S, p.slot, n => 'Is ' + n + ' vaulted?'); if (r.answer) return r.answer;
    let list = places(dropsOf(S.ctx, r.name));
    if (!list.length) for (const x of partDrops(S.ctx, r.name)) list = list.concat(x.list);
    const relics = list.filter(s => s.kind === 'Relic');
    if (!relics.length) return none(r.note + 'No relic in the drop tables holds ' + r.name + ', so it can\'t be vaulted or not.', { asks: ['Where do I get ' + r.name + '?'] });
    S.results.push({ name: 'relics', args: { name: r.name }, result: { found: true, inWords: relics.slice(0, 8).map(place), source: 'the drop tables Pantheon holds' } });
    const sale = relics.some(s => s.varzia), open = list.some(s => !s.vaulted && !s.varzia);
    return say(r.note + (open ? (p.more === 'open' ? 'Yes: ' : 'No: ') + r.name + ' can still be had. ' : sale ? (p.more === 'open' ? 'Yes: it is vaulted, but' : 'Yes, but') + ' Varzia sells relics with it right now. ' : (p.more === 'open' ? 'No' : 'Yes') + ': every relic with ' + r.name + ' is vaulted. ') + (open || sale ? 'For example ' + place(list.find(s => (open ? !s.vaulted && !s.varzia : s.varzia))) + '.' : 'You can still trade for it.'));
  }
  function relicFrom(S, p) {
    const name = cased(p.slot), list = places(dropsOf(S.ctx, name + ' Relic'));
    if (!list.length) { const v = relicVaulted(S, name); v.text = v.text.replace(/^(Yes|No): /, ''); return v; }
    S.name = name; look(S, 'get_drops', { name: name + ' Relic' });
    return say(name + ' can drop from ' + list.slice(0, 3).map(place).join('; ') + '.' + (list.length > 3 ? ' ' + n0(list.length - 3) + ' more ' + word(list.length - 3, 'place has it', 'places have it') + '.' : ''));
  }
  function hasPrime(S, p) {
    const base = p.slot.replace(/ prime$/, ''), it = lookup(indexOf(S.ctx), base + ' prime'), r = named(S.ctx, base);
    S.name = it ? it.name : r.name;
    if (it) look(S, 'get_item', { name: it.name });
    return it ? say('Yes, there is ' + it.name + '.', { asks: ['Is ' + it.name + ' vaulted?'] }) : say('The game data Pantheon holds has no ' + r.name + ' Prime.');
  }
  function relic(S, p) {
    const name = cased(p.slot);
    let r = null;
    try { r = S.ctx.relic ? S.ctx.relic(name) : null; } catch (e) { r = null; }
    if (!r || !r.rewards.length) return none('Pantheon\'s game data has no relic named ' + name + '.');
    S.name = r.name;
    S.results.push({ name: 'relic', args: { name: r.name }, result: { found: true, inWords: r.rewards.map(x => x.name + ' (' + x.rarity + ')'), source: 'DE\'s game data' } });
    const of = k => r.rewards.filter(x => key(x.rarity) === k).map(x => x.name);
    return say(name + ' holds ' + [['rare', 'rare'], ['uncommon', 'uncommon'], ['common', 'common']].map(([k, w]) => (of(k).length ? andList(of(k)) + ' (' + w + ')' : '')).filter(Boolean).join('; ') + '.');
  }
  function recipe(S, p) {
    const r = thing(S, p.slot, n => 'What does it take to build ' + n + '?'); if (r.answer) return r.answer;
    let c = null;
    try { c = S.ctx.recipeFor ? S.ctx.recipeFor(r.name) : null; } catch (e) { c = null; }
    if (!c) return none(r.note + 'Pantheon knows no Foundry recipe for ' + r.name + '.', { asks: ['Where do I get ' + r.name + '?'] });
    const acc = S.ctx.has && S.ctx.has.account, lines = c.parts.map(x => n0(x.count) + ' ' + x.name + (acc && x.have != null ? ' (you have ' + n0(x.have) + ')' : ''));
    S.results.push({ name: 'recipe', args: { name: r.name }, result: { found: true, inWords: lines, source: 'DE\'s game data' + (acc ? ', the account copy' : '') } });
    const short = acc ? c.parts.filter(x => x.have != null && x.have < x.count) : [];
    return say(r.note + 'Building ' + r.name + ' takes ' + andList(lines) + (c.credits ? ', ' + n0(c.credits) + ' credits' : '') + (c.seconds ? ' and ' + PantheonGoals.duration(c.seconds) : '') + '.'
      + (acc ? (short.length ? ' You are short of ' + andList(short.map(x => x.name)) + '.' : c.credits > (Number(S.ctx.credits) || 0) ? ' You have the parts but not the credits.' : ' You have everything it takes, besides the blueprint if you don\'t own it.') : ''),
      { go: go('ganesha', 'goals', 'Open Goals') });
  }
  const plain = s => String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().replace(/\.?$/, '.');
  // A Warframe's ability by its own name, when no item has that name: { a, at, of } or null (a Prime's is told as the
  // plain Warframe's).
  function abilityNamed(ctx, slot) {
    const k = String(slot || '').replace(ARTICLE, '').replace(/ ability$/, '');
    if (!k || indexOf(ctx).by.has(k)) return null;
    let hit = null;
    for (const it of ctx.items || []) {
      if (it.kind !== 'Warframe' || !it.entry || !Array.isArray(it.entry.abilities)) continue;
      const at = it.entry.abilities.findIndex(a => a && key(a.abilityName) === k);
      if (at >= 0 && at < 4 && (!hit || it.name.length < hit.of.name.length)) hit = { a: it.entry.abilities[at], at, of: it };
    }
    return hit;
  }
  function effect(S, p) {
    const power = abilityNamed(S.ctx, p.slot);
    if (power) {
      S.name = power.of.name;
      S.results.push({ name: 'ability', args: { name: power.a.abilityName }, result: { found: true, inWords: [power.of.name + ': ' + power.a.abilityName], source: 'DE\'s game data' } });
      return say(power.a.abilityName + ' is ' + power.of.name + '\'s ' + ['first', 'second', 'third', 'fourth'][power.at] + ' ability.' + (power.a.description ? ' ' + plain(power.a.description) : ''), { asks: ['What are ' + power.of.name + '\'s abilities?'] });
    }
    // A damage type, a syndicate or shop: told by its own table.
    const bare = String(p.slot || '').replace(ARTICLE, ''), type = Object.keys(S.ctx.damageTypes || {}).find(t => key(t) === bare.replace(/ damage$/, '')), shop = syndicateIn(S.ctx, bare);
    if (type) return weak(S, { type });
    if (shop && !indexOf(S.ctx).by.has(bare)) return shopOf(S, { more: shop });
    const r = thing(S, p.slot, n => 'What does ' + n + ' do?'); if (r.answer) return r.answer;
    return about(S, r);
  }
  const NTH = { 1: 0, 2: 1, 3: 2, 4: 3, first: 0, second: 1, third: 2, fourth: 3, '1st': 0, '2nd': 1, '3rd': 2, '4th': 3, ultimate: 3, ult: 3 };
  function nth(S, p) {
    const it = named(S.ctx, p.slot).item, a = ((it && it.entry && it.entry.abilities) || [])[NTH[p.more]];
    return a && a.abilityName ? effect(S, { slot: key(a.abilityName) }) : abilities(S, p);
  }
  function abilities(S, p) {
    const r = thing(S, p.slot, n => 'What are ' + n + '\'s abilities?'); if (r.answer) return r.answer;
    const i = look(S, 'get_item', { name: r.name });
    return i.abilities && i.abilities.length ? say(r.note + r.name + '\'s abilities are ' + andList(i.abilities) + '.') : notKind(r, 'abilities');
  }
  // An item in short: what it is, its main numbers, whether it can be used and is owned.
  function about(S, r) {
    if (!r.item) return where(S, { slot: key(r.name) });
    const i = look(S, 'get_item', { name: r.name }), out = [], kind = { Weapon: 'a weapon', Warframe: 'a Warframe', Mod: 'a mod', Arcane: 'an arcane', Resource: 'a resource', Companion: 'a companion', Archwing: 'an Archwing', Necramech: 'a Necramech' }[r.item.kind] || 'an item';
    if (r.item.kind === 'Mod' || r.item.kind === 'Arcane') {
      out.push(i.effectAtMaxRank ? r.name + ' at max rank: ' + i.effectAtMaxRank + '.' : r.name + ' is ' + kind + '.');
      if (i.compatName) out.push('It fits: ' + String(i.compatName).toLowerCase() + '.');
    } else if (i.criticalChance || i.damage != null) out.push(words(i)[0]);
    else if (i.abilities) { out.push(r.name + ' is ' + kind + '. ' + words(i)[0]); if (i.health != null) out.push(words(i)[1]); }
    else out.push(r.name + ' is ' + kind + '.' + (i.description ? ' ' + String(i.description).replace(/\s+/g, ' ').trim().replace(/\.?$/, '.') : ''));
    if (i.masteryRankNeeded) out.push('It needs Mastery Rank ' + i.masteryRankNeeded + (i.playerMasteryRank != null ? '; yours is ' + i.playerMasteryRank : '') + '.');
    if (i.playerOwnsIt != null) out.push(i.playerOwnsIt ? 'You own it.' : 'You don\'t own it.');
    return say(r.note + out.join(' '), { asks: ['Where do I get ' + r.name + '?'] });
  }
  // "The Market sells it for 325 platinum", or ''.
  function marketLine(S, name) {
    let ways = null;
    try { ways = S.ctx.waysFor ? S.ctx.waysFor(name) : null; } catch (e) { ways = null; }
    const t = ((ways && ways.lines) || []).find(x => /^The Market sells it .*platinum/.test(x));
    if (!t) return '';
    S.results.push({ name: 'market', args: { name }, result: { found: true, inWords: [t], source: 'Pantheon\'s Market table' } });
    return t.replace(/\bit\b/, name) + '.';
  }
  // The shops' lines for a thing the item list doesn't hold, or whose blueprint is what they sell.
  function shopsFor(S, name) {
    const k = key(name).replace(/ blueprint$/, ''), list = (S.ctx.shops || []).filter(w => key(w.ware) === k || key(w.ware) === k + ' blueprint');
    if (list.length) S.results.push({ name: 'shops', args: { name }, result: { found: true, inWords: list.map(w => w.shop + ': ' + w.ware), source: 'Pantheon\'s shop tables' } });
    return list.map(w => ({ shop: w.shop, cost: w.cost, currency: w.currency, rankNeeded: w.rank, ware: w.ware }));
  }
  function price(S, p) {
    if (p.more === 'spare') return priced(S, {});
    const r = thing(S, p.slot, n => 'What is ' + n + ' worth?'); if (r.answer) return r.answer;
    return priced(S, r);
  }
  function priced(S, r) {
    const res = look(S, 'get_prices', r.name ? { name: r.name } : {}), w = words(res);
    const sell = go('seshat', 'sell', 'Open Selling');
    if (res.found !== false) return say((r.note || '') + (r.name ? w.join(' ') : w.slice(0, 3).join(' ')), { go: sell });
    // No price among players: what the game's own Market asks is still an answer.
    const shop = r.name ? marketLine(S, r.name) : '';
    if (shop) return say((r.note || '') + shop + ' I have no price for it among players' + (S.ctx.prices && S.ctx.prices.off ? ': trade prices are switched off in Settings.' : '.'), S.ctx.prices && S.ctx.prices.off ? {} : { go: sell });
    if (S.ctx.prices && S.ctx.prices.off) return none('Trade prices are switched off in Settings, so I have none.', { go: go('settings', 'data', 'Open Settings') });
    return none((r.note || '') + (r.name ? 'I have no trade price for ' + r.name + '. ' : 'Your spare Prime parts are not worked out yet. ') + 'Open Selling in the Ledger and press "Get prices": Pantheon asks warframe.market only when you do.', { go: sell });
  }
  function gearOf(S, p) {
    const no = needsAccount(S); if (no) return no;
    const r = thing(S, p.slot, n => 'What is on my ' + n + '?'); if (r.answer) return r.answer;
    const g = look(S, 'get_gear', { name: r.name }), w = words(g);
    if (!g.found) return say(r.note + w.join(' '));
    const pickCfg = () => g.configs.find(c => c.inUse) || g.configs.find(c => c.mods.length) || g.configs[0];
    if (p.more === 'forma') return say(r.note + (g.forma ? 'Your ' + g.name + ' has ' + g.forma + ' Forma on it.' : 'Your ' + g.name + ' has no Forma on it.'));
    if (p.more === 'rank') return say(r.note + (p.max ? (g.rank >= (/^(Kuva|Tenet|Coda) /.test(g.name) ? 40 : 30) ? 'Yes. ' : 'No. ') : '') + 'Your ' + g.name + ' is rank ' + g.rank + '.');
    if (p.more === 'shards') return say(r.note + (g.kind === 'Warframe' ? (g.shards.length ? 'Your ' + g.name + ' has these Archon Shards: ' + g.shards.map(s => (s.tauforged ? 'Tauforged ' : '') + s.colour + ' (' + s.stat + ')').join(', ') + '.' : 'Your ' + g.name + ' has no Archon Shards.') : 'Archon Shards go on Warframes only.'));
    if (p.more === 'helminth') return say(r.note + (w.find(x => /Helminth abilit/.test(x)) || 'Only Warframes can have a Helminth ability.'));
    const c = pickCfg();
    if (!c) return say(r.note + 'Nothing is fitted on your ' + g.name + ' in any config.');
    const label = c.label.replace(/^Config/, 'config') + (c.inUse ? ', the one in use,' : '');
    if (p.more === 'arcanes') return say(r.note + (c.arcanes.length ? 'On ' + label + ' your ' + g.name + ' has ' + andList(c.arcanes) + '.' : 'No arcanes are on ' + label + ' of your ' + g.name + '.'));
    const mods = c.mods.concat([c.aura, c.exilus, c.stance].filter(Boolean)).map(m => m.name);
    return say(r.note + (mods.length ? 'On ' + label + ' your ' + g.name + ' has ' + andList(mods) + '.' : 'No mods are on ' + label + ' of your ' + g.name + '.') + (g.configs.length > 1 ? ' It has ' + g.configs.length + ' configs with something fitted.' : ''));
  }
  function modValue(S, p) {
    let name = '';
    if (p.slot && !IT.test(p.slot)) { const r = thing(S, p.slot, n => 'Which mod does the least on my ' + n + '?'); if (r.answer) return r.answer; name = r.name; }
    const v = look(S, 'get_mod_values', name ? { name } : {});
    return v.found === false ? none(words(v).join(' '), { go: go('hephaestus', '', 'Open Build') })
      : say(p.more === 'least' ? words(v)[0] : 'What each part adds, most first: ' + v.rows.slice(0, 5).map(x => x.name + ' (' + x.adds.join(', ') + ')').join('; ') + '.' + (v.rows.length > 5 ? ' The rest is under "What Pantheon looked up".' : ''));
  }
  function buildsOf(S, p) {
    let name = '';
    if (p.slot && !IT.test(p.slot)) { const r = thing(S, p.slot, n => 'What builds do I have for ' + n + '?'); if (r.answer) return r.answer; name = r.name; }
    const b = look(S, 'get_builds', name ? { name } : {}), w = words(b);
    return say(w.slice(0, 3).join(' '), { go: go('hephaestus', 'saved', 'Open Saved builds') });
  }
  function rivens(S) {
    const no = needsAccount(S); if (no) return no;
    const v = S.ctx.rivens, open = { go: go('muninn', 'mods', 'Open Mods and Rivens') };
    if (!v) return none('Pantheon can\'t tell which Rivens you have.', open);
    S.results.push({ name: 'rivens', args: {}, result: { found: true, inWords: v.names.length ? v.names : ['None.'], source: 'the account copy Pantheon holds' } });
    return say(v.names.length || v.veiled ? 'You have ' + n0(v.names.length) + ' ' + word(v.names.length, 'Riven', 'Rivens') + (v.veiled ? ' and ' + n0(v.veiled) + ' still veiled' : '') + '.' : 'You have no Rivens.', open);
  }
  function account(S, p) {
    const no = needsAccount(S); if (no) return no;
    const a = look(S, 'get_account');
    const list = (names, one, many) => 'You own ' + n0(names.length) + ' ' + word(names.length, one, many) + (p.list && names.length ? ': ' + some(names, 40) : '') + '.';
    switch (p.more) {
      case 'mastery': return say('Your Mastery Rank is ' + a.masteryRank + '.', { go: go('lugh', 'mastery', 'Open Mastery') });
      case 'credits': return say('You have ' + n0(a.credits) + ' credits.');
      case 'platinum': return say('You have ' + n0(a.platinum) + ' platinum.');
      case 'endo': return say('You have ' + n0(a.endo) + ' Endo.');
      case 'warframes': return say(list(a.warframesOwned, 'Warframe', 'Warframes'), { go: go('muninn', 'arsenal', 'Open Arsenal') });
      case 'weapons': return say(list(a.weaponsOwned, 'weapon', 'weapons'), { go: go('muninn', 'arsenal', 'Open Arsenal') });
      case 'hostile': { const h = a.syndicates.filter(s => Number(s.rank) < 0).map(s => s.syndicate); return say(h.length ? 'You are hostile with ' + andList(h) + '.' : 'You are hostile with no syndicate.'); }
      case 'goals': return say(a.goals.length ? 'Your goals: ' + andList(a.goals) + '.' : 'You have set no goals in Pantheon.', { go: go('ganesha', 'goals', 'Open Goals'), asks: a.goals.length ? ['What do my goals still need?'] : [] });
      case 'standing': return say(a.syndicates.length ? 'Your ranks: ' + a.syndicates.map(s => s.syndicate + ' ' + s.rank).join(', ') + '.' : 'Pantheon has no syndicate ranks for you.', { go: go('ebisu', 'standing', 'Open Standing') });
      default: return say(words(a).slice(0, 3).join(' '));
    }
  }
  // Every owned weapon that needs a higher Mastery Rank than the named thing.
  function higher(S, p) {
    const no = needsAccount(S); if (no) return no;
    const r = thing(S, p.slot); if (r.answer) return r.answer;
    const need = look(S, 'get_item', { name: r.name }).masteryRankNeeded;
    if (need == null) return notKind(r, 'Mastery Rank requirement');
    const ix = indexOf(S.ctx), rows = [], seen = new Set();
    for (const o of S.ctx.owned || []) { const it = o.kind !== 'Warframe' && !seen.has(o.name) && ix.by.get(key(o.name)); seen.add(o.name); const m = it && it.entry ? Number(it.entry.masteryReq) || 0 : 0; if (m > need) rows.push({ name: o.name, m }); }
    rows.sort((a, b) => b.m - a.m || a.name.localeCompare(b.name));
    const lines = rows.map(x => x.name + ' (' + x.m + ')');
    S.results.push({ name: 'higher', args: { name: r.name }, result: { found: true, inWords: lines.length ? lines : ['None.'], source: 'DE\'s game data, the account copy' } });
    return say(rows.length ? 'Yes. ' + r.name + ' needs Mastery Rank ' + need + ', and these of yours need more: ' + some(lines, 6) + '.' : 'No. ' + r.name + ' needs Mastery Rank ' + need + ', and nothing you own needs more.');
  }
  const syndicates = ctx => ((ctx.standing || []).map(s => s.name)).concat((ctx.shops || []).map(s => s.shop)).filter((n, i, a) => n && a.indexOf(n) === i);
  function syndicateIn(ctx, q) { return syndicates(ctx).filter(n => { const k = key(n); return k.length > 3 && new RegExp(' ' + k.replace(/^the /, '').replace(/s$/, '') + 's? ').test(' ' + q + ' '); }).sort((a, b) => b.length - a.length)[0] || ''; }
  function syndicate(S, p) {
    const no = needsAccount(S); if (no) return no;
    const s = (S.ctx.standing || []).find(x => oneName(x.name) === oneName(p.more));
    look(S, 'get_account');
    return s ? say('Your rank with ' + s.name + ' is ' + s.rank + ', with ' + n0(s.standing) + ' standing.', { go: go('ebisu', 'standing', 'Open Standing') }) : none('Pantheon has no rank of yours with ' + p.more + '.', { go: go('ebisu', 'standing', 'Open Standing') });
  }
  const oneName = n => key(n).replace(/^the /, '').replace(/s$/, '');
  // What a shop or syndicate sells, and the player's rank there.
  function shopOf(S, p) {
    const list = (S.ctx.shops || []).filter(w => oneName(w.shop) === oneName(p.more) && (!w.turn || w.now)), names = list.map(w => w.ware).filter((n, i, a) => a.indexOf(n) === i);
    const st = (S.ctx.standing || []).find(x => oneName(x.name) === oneName(p.more)), open = { go: go('ebisu', 'shops', 'Open Shops') };
    if (!names.length) return none('Pantheon has no list of what ' + p.more + ' sells now.', open);
    S.results.push({ name: 'shop', args: { name: p.more }, result: { found: true, inWords: list.slice(0, 60).map(w => w.ware + (w.cost != null ? ', ' + n0(w.cost) + ' ' + w.currency : '') + (w.rank != null ? ', rank ' + w.rank : '')), source: 'Pantheon\'s shop table (WARFRAME Wiki)' } });
    return say(p.more + ' sells ' + n0(names.length) + ' ' + word(names.length, 'thing', 'things') + ', such as ' + some(names, 5).replace(/ and [\d.,]+ more$/, '') + '.' + (st ? ' Your rank there is ' + st.rank + '.' : ''), open);
  }
  // The Warframes or weapons the account does not hold.
  function unowned(S, p) {
    const no = needsAccount(S); if (no) return no;
    const mine = new Set((S.ctx.owned || []).map(o => key(o.name))), kind = p.more === 'warframes' ? 'Warframe' : 'Weapon';
    const list = (S.ctx.items || []).filter(it => it.kind === kind && (!p.prime || / Prime$/.test(it.name)) && !mine.has(key(it.name))).map(it => it.name).sort((a, b) => a.localeCompare(b));
    S.results.push({ name: 'unowned', args: { what: p.more }, result: { found: true, inWords: list.length ? list : ['None.'], source: 'DE\'s game data, the account copy' } });
    return say(list.length ? 'You don\'t own ' + n0(list.length) + ' of the ' + (p.prime ? 'Prime ' : '') + p.more + ' in the game data: ' + some(list, kind === 'Warframe' ? 25 : 10) + '.' : 'You own every one of them.', { go: go('lugh', 'mastery', 'Open Mastery') });
  }
  function goal(S, p) {
    const no = needsAccount(S); if (no) return no;
    const r = thing(S, p.slot); if (r.answer) return r.answer;
    look(S, 'get_account');
    const on = (S.ctx.goals || []).some(g => key(g) === key(r.name)), gear = r.item && /^(Warframe|Weapon|Companion|Archwing|Necramech)$/.test(r.item.kind);
    return say((on ? 'Yes, ' + r.name + ' is one of your goals.' : 'No, ' + r.name + ' is not one of your goals.') + (gear ? (look(S, 'do_i_own', { name: r.name }).owned ? ' You own it.' : ' You don\'t own it.') : ''));
  }
  function goalLine(g) {
    const miss = (g.missing || []).map(m => n0(m.count) + ' ' + m.name);
    return g.goal + (g.state === 'have' ? ': you have it already.' : g.state === 'coming' ? ' is being built in the Foundry.' : g.state === 'ready' ? ' can be built now.' : miss.length ? ' still needs ' + some(miss, 6) + '.' : ' still needs things.')
      + (g.creditsShort > 0 ? ' You are ' + n0(g.creditsShort) + ' credits short.' : '');
  }
  function needs(S, p) {
    const no = needsAccount(S); if (no) return no;
    const g = look(S, 'get_goal_needs'), open = go('ganesha', 'missing', 'Open Missing');
    if (p.slot) {
      const r = thing(S, p.slot, n => 'What do I still need for ' + n + '?'); if (r.answer) return r.answer;
      const at = (g.goals || []).findIndex(x => key(x.goal).replace(/ x\d+$/, '') === key(r.name));
      return at >= 0 ? say(r.note + goalLine(g.goals[at]), { go: open }) : recipe(S, { slot: key(r.name) });
    }
    if (!g.goals) return say(words(g).join(' ').replace('the Ganesha page', 'the Goals page'), { go: go('ganesha', 'goals', 'Open Goals') });
    const more = g.goals.length - 4;
    return say(g.goals.slice(0, 4).map(goalLine).join(' ') + (more > 0 ? ' And ' + more + ' more ' + word(more, 'goal', 'goals') + '.' : ''), { go: open });
  }
  function foundry(S) { const no = needsAccount(S); if (no) return no; return say(words(look(S, 'get_foundry')).join(' '), { go: go('muninn', 'foundry', 'Open Foundry') }); }
  function helminth(S, p) {
    const no = needsAccount(S); if (no) return no;
    const h = look(S, 'get_helminth'), w = words(h);
    const pick = !h.found ? w : p.more === 'rank' ? w.filter(x => /is rank/.test(x)) : p.more === 'offers' ? (h.offers.length ? w.filter(x => /invigoration offers/.test(x)) : ['Pantheon knows of no invigoration offers this week.']) : p.more === 'secretions' ? w.filter(x => /^Its secretions/.test(x)) : p.more === 'subsumed' ? w.filter(x => /subsumed/.test(x)) : [w[0]];
    return say(pick.join(' ').replace(/^Its /, 'Your Helminth\'s ').replace(/^You have subsumed (\d+) Warframes into it/, 'You have subsumed $1 Warframes'), { go: go('kairos', 'helminth', 'Open Helminth') });
  }

  // ---------- What is on in the game ----------
  const EVENT = { sortie: /^sortie$/i, archon: /^archon hunt/i, circuit: /^the circuit/i, baro: /^baro/i, varzia: /^prime resurgence/i, darvo: /^darvo/i, nightwave: /^nightwave/i, calendar: /^1999/i, daily: /^daily reset/i, weekly: /^weekly reset/i };
  const TAB = { baro: 'ahead', nightwave: 'nightwave', calendar: 'calendar', circuit: 'week', archon: 'week', weekly: 'week' };
  const toWorld = id => go('kairos', TAB[id] || 'now', 'Open World');
  const noWorld = S => (S.ctx.has && S.ctx.has.world ? null : none('Pantheon has no live game info right now. It is asked from the game\'s own servers every few minutes.', { go: toWorld('') }));
  const when = e => String(e.when || '').replace(/^ends /, '');
  function world(S, p) {
    const no = noWorld(S); if (no) return no;
    const w = look(S, 'get_world'), id = p.more, e = (S.ctx.events || []).find(x => EVENT[id] && EVENT[id].test(x.name)), more = { go: toWorld(id) }, rows = t => { try { return (S.ctx.worldRows && S.ctx.worldRows(t)) || []; } catch (x) { return []; } };
    const missions = t => { const r = rows(t).filter(x => x.text && !/reward/i.test(x.group || '')).slice(0, 3); return r.length ? ' Missions: ' + r.map(x => x.text.replace(/^Archon Hunt: /, '') + (x.detail ? ', ' + x.detail.replace(/ \u00b7 /g, ', ') : '')).join('; ') + '.' : ''; };
    if (id === 'all') return say(words(w).slice(0, -1).slice(0, 8).join(' '), more);
    if (id === 'host') return none('Pantheon has no data on who hosts Nightwave.' + (e ? ' This season ends ' + when(e) + '.' : ''), more);
    if (!e) return none('The game\'s live info says nothing about that right now.', more);
    switch (id) {
      case 'baro': {
        const here = /leaves/.test(e.name), at = (String(e.detail).match(/\bat (.+)$/) || [])[1];
        return say((p.now ? (here ? 'Yes. ' : 'No. ') : '') + (here ? 'Baro Ki\'Teer is here' + (at ? ', at ' + at : '') + ', and leaves ' + when(e) + '.' : 'Baro Ki\'Teer arrives ' + when(e) + (at ? ', at ' + at : '') + '.'), more);
      }
      case 'sortie': return say('Today\'s Sortie is against ' + e.detail + ' and ends ' + when(e) + '.' + missions('sortie'), more);
      case 'archon': return say('This week\'s Archon Hunt is against ' + e.detail + ' and ends ' + when(e) + '.' + missions('archon'), more);
      case 'circuit': return say((e.detail ? 'The Circuit this week. ' + e.detail + '.' : 'The Circuit') + ' It changes ' + when(e) + '.', more);
      case 'varzia': return say('Varzia has ' + String(e.detail).replace(/ from Varzia$/, '') + ' in Prime Resurgence. They change ' + when(e) + '.', more);
      case 'darvo': return say('Darvo\'s deal' + (e.detail ? ': ' + e.detail : '') + '. It ends ' + when(e) + '.', more);
      case 'nightwave': {
        let acts = null;
        if (p.acts) try { acts = S.ctx.acts ? S.ctx.acts() : null; } catch (x) { acts = null; }
        const all = acts ? acts.daily.concat(acts.weekly) : [];
        if (all.length) {
          const open = all.filter(a => !a.done), line = a => a.name + (a.required > 1 ? ' (' + (acts.known ? n0(a.progress) + ' of ' : '') + n0(a.required) + ')' : '');
          S.results.push({ name: 'nightwave', args: {}, result: { found: true, inWords: all.map(a => line(a) + (a.done ? ': done' : '')), source: 'the game\'s live info' + (acts.known ? ', the account copy' : '') } });
          return say((acts.known ? n0(all.length - open.length) + ' of the ' + n0(all.length) + ' Nightwave acts now are done.' + (open.length ? ' Left: ' : '') : 'The Nightwave acts now: ') + (open.length ? some(open.map(line), 12) + '.' : ''), more);
        }
        return say((p.acts ? 'I have no list of the acts right now. ' : '') + 'This Nightwave season ends ' + when(e) + '.', more);
      }
      case 'calendar': return say('This 1999 calendar season ends ' + when(e) + '.', more);
      case 'daily': return say('The daily reset is ' + when(e) + '.', more);
      default: return say('The weekly reset is ' + when(e) + '.', more);
    }
  }
  const CYCLES = [['Plains of Eidolon', /\b(cetus|plains?|eidolons?|teralysts?|poe)\b/], ['Orb Vallis', /\b(vallis|orb|fortuna)\b/], ['Cambion Drift', /\b(cambion|deimos|necralisk|drift|fass|vome)\b/], ['Zariman', /\bzariman\b/], ['Earth', /\bearth\b/], ['Duviri', /\bduviri|spiral\b/]];
  function cycle(S, p) {
    const no = noWorld(S); if (no) return no;
    look(S, 'get_world');
    const c = (S.ctx.cycles || []).find(x => key(x.name).includes(key(p.more).split(' ')[0]));
    if (!c) return none('The game\'s live info has no cycle for ' + p.more + ' right now.', { go: toWorld('') });
    const at = (/^(Plains|Orb|Cambion|Zariman)/.test(c.name) ? 'on the ' : c.name === 'Duviri' ? 'in ' : 'on ') + c.name;
    // ("What about Vallis?" after a question about the night: the Vallis has none.)
    if (p.want && (key(c.state) === p.want || key(c.next) === p.want)) { const yes = key(c.state) === p.want; return say(yes ? 'It is ' + c.state.toLowerCase() + ' ' + at + ' now, until ' + c.next.toLowerCase() + ' ' + c.changes + '.' : (p.now ? 'No, it is ' + c.state.toLowerCase() + ' now. ' : '') + cased(p.want) + ' ' + at + ' starts ' + c.changes + '.', { go: toWorld('') }); }
    return say(c.name + ': ' + c.state + ' now, ' + c.next + ' ' + c.changes + '.', { go: toWorld('') });
  }
  const ROWS = { fissures: 'fissures', alerts: 'alerts', invasions: 'invasions', events: 'events', incursions: 'Steel Path incursions' };
  function list(S, p) {
    const no = noWorld(S); if (no) return no;
    let rows = [];
    try { rows = (S.ctx.worldRows && S.ctx.worldRows(p.more)) || []; } catch (e) { rows = []; }
    if (p.more === 'fissures') { const tier = p.tier ? cased(p.tier) : ''; rows = rows.filter(r => !!r.hard === !!p.hard && (!tier || String(r.text + ' ' + r.detail + ' ' + (r.group || '')).includes(tier))); }
    if (!rows.length) return none('No ' + (p.hard ? 'Steel Path ' : '') + (p.tier ? cased(p.tier) + ' ' : '') + ROWS[p.more] + ' are listed right now.', { go: toWorld('') });
    const lines = rows.map(r => [r.text, String(r.detail || '').replace(/ \u00b7 /g, ', ')].filter(Boolean).join(', ') + (r.left ? ', ' + r.left + ' left' : ''));
    S.results.push({ name: 'world list', args: { what: ROWS[p.more] }, result: { found: true, inWords: lines.slice(0, 14), source: 'the game\'s live info as Pantheon reads it' } });
    return say(n0(rows.length) + ' ' + (p.hard && p.more === 'fissures' ? 'Steel Path ' : '') + (rows.length === 1 ? ROWS[p.more].replace(/s$/, '') : ROWS[p.more]) + ' now: ' + lines.slice(0, 5).join('; ') + '.' + (rows.length > 5 ? ' World lists them all.' : ''), { go: toWorld('') });
  }
  function baroStock(S, p) {
    const no = noWorld(S); if (no) return no;
    const b = S.ctx.baro;
    if (!b || !b.here || !b.items.length) { const a = world(S, { more: 'baro' }); return say('Baro is not here, and what he brings is only known once he is. ' + a.text, { go: toWorld('baro') }); }
    S.results.push({ name: 'baro', args: {}, result: { found: true, inWords: b.items.map(x => x.name), source: 'the game\'s live info as Pantheon reads it' } });
    if (p.slot) {
      const r = thing(S, p.slot, n => 'Does Baro have ' + n + '?'); if (r.answer) return r.answer;
      const hit = b.items.find(x => key(x.name) === key(r.name)), cost = (S.ctx.shops || []).find(w => w.turn === 'baro' && w.cost != null && key(w.ware) === key(r.name));
      return say(hit ? 'Yes, Baro has ' + hit.name + ' this time' + (cost ? ', for ' + n0(cost.cost) + ' ' + cost.currency : '') + '.' : 'No, Baro did not bring ' + r.name + ' this time.', { go: toWorld('baro') });
    }
    return say('Baro brought ' + n0(b.items.length) + ' things: ' + some(b.items.map(x => x.name), 12) + '.', { go: toWorld('baro') });
  }
  function teshin(S) {
    const t = S.ctx.teshin;
    if (!t || !t.name) return none('Pantheon could not read Teshin\'s weekly offer.', { go: go('ebisu', 'shops', 'Open Shops') });
    S.results.push({ name: 'teshin', args: {}, result: { found: true, inWords: [t.name], source: 'Pantheon\'s shop table (WARFRAME Wiki), by its eight-week rota' } });
    return say('Teshin offers ' + t.name + ' for ' + (t.cost ? n0(t.cost) + ' ' : '') + (t.currency || 'Steel Essence') + ' this week.', { go: go('ebisu', 'shops', 'Open Shops') });
  }

  // ---------- Damage types ----------
  const FACTIONS = ['Kuva Grineer', 'Corpus Amalgam', 'Infested Deimos', 'The Murmur', 'Grineer', 'Corpus', 'Infested', 'Orokin', 'Sentient', 'Narmer', 'Zariman', 'Scaldra', 'Techrot', 'Anarchs', 'Overguard'];
  const ALSO = { fire: 'heat', ice: 'cold', electric: 'electricity', electrical: 'electricity', elec: 'electricity', poison: 'toxin', mag: 'magnetic', rad: 'radiation' };
  const typeIn = (ctx, q) => { const w = ' ' + q.split(' ').map(x => ALSO[x] || x).join(' ') + ' '; return Object.keys(ctx.damageTypes || {}).find(t => w.includes(' ' + key(t) + ' ')) || ''; };
  const factionIn = q => FACTIONS.find(f => (' ' + q + ' ').includes(' ' + key(f).replace(/^the /, '') + ' ') || (' ' + q + ' ').includes(' ' + key(f) + 's ')) || '';
  function weak(S, p) {
    const types = S.ctx.damageTypes, src = { source: 'WARFRAME Wiki, Damage' };
    if (!types) return none('Pantheon\'s damage tables are not loaded.');
    const foe = f => FACTIONS.includes(f);
    if (p.type && p.faction) {
      const t = types[p.type], up = (t.Positives || []).includes(p.faction), down = (t.Negatives || []).includes(p.faction), best = Object.keys(types).filter(x => (types[x].Positives || []).includes(p.faction));
      S.results.push({ name: 'damage', args: { type: p.type, faction: p.faction }, result: Object.assign({ found: true, inWords: ['Weak to: ' + (best.join(', ') || 'nothing')] }, src) });
      return say((up ? 'Yes: ' + p.type + ' does 50% more damage to ' : down ? 'No: ' + p.type + ' does 50% less damage to ' : p.type + ' does neither more nor less damage to ') + p.faction + '.' + (!up && best.length ? ' ' + p.faction + ' takes 50% more from ' + andList(best) + '.' : ''));
    }
    if (p.type) {
      const t = types[p.type], up = (t.Positives || []).filter(foe), down = (t.Negatives || []).filter(foe);
      S.results.push({ name: 'damage', args: { type: p.type }, result: Object.assign({ found: true, inWords: ['More damage to: ' + (up.join(', ') || 'none'), 'Less damage to: ' + (down.join(', ') || 'none')] }, src) });
      return up.length || down.length ? say(p.type + ' does ' + [up.length ? '50% more damage to ' + andList(up) : '', down.length ? '50% less to ' + andList(down) : ''].filter(Boolean).join(', and ') + '.') : say(p.type + ' does the same damage to every faction.');
    }
    let faction = p.faction, lead = '';
    if (!faction) {
      let e = null;
      try { e = S.ctx.enemyFaction ? S.ctx.enemyFaction(IT.test(p.slot) && S.it ? S.it : p.slot.replace(ARTICLE, '')) : null; } catch (x) { e = null; }
      // A short or misspelt name ("ruk").
      if (!e) { const f = PLACES.foe(S, p.slot); try { e = f && S.ctx.enemyFaction ? S.ctx.enemyFaction(f.name) : null; } catch (x) { e = null; } }
      if (!e) return none('I don\'t know an enemy or faction named "' + p.slot + '".', { go: go('mimir', '', 'Open Look up') });
      faction = e.faction; lead = e.name + ' counts as ' + faction + '. ';
    }
    const up = Object.keys(types).filter(t => (types[t].Positives || []).includes(faction)), down = Object.keys(types).filter(t => (types[t].Negatives || []).includes(faction));
    S.results.push({ name: 'damage', args: { faction }, result: Object.assign({ found: true, inWords: ['Weak to: ' + (up.join(', ') || 'nothing'), 'Resists: ' + (down.join(', ') || 'nothing')] }, src) });
    if (!up.length && !down.length) return say(lead + faction + ' takes the same from every damage type.');
    return say(lead + (up.length ? faction + ' takes 50% more damage from ' + andList(up) : faction + ' is weak to no damage type') + (down.length ? ', and 50% less from ' + andList(down) : '') + '.');
  }

  // ---------- Pantheon itself ----------
  function page(S) {
    const p = S.ctx.page;
    if (!p || !p.name) return none('I can\'t tell which page is open.');
    look(S, 'get_page');
    const says = (p.says || []).slice(0, 3).join(' '), open = p.card && p.card.open ? 'Open on it: ' + p.card.open.name + '.' : p.item ? 'Open on it: ' + p.item + '.' : '';
    return say('This is ' + (p.name === 'Home' || p.name === 'Settings' ? p.name : p.name + (p.job ? ' (' + p.job.toLowerCase() + ')' : '')) + (p.tab ? ', on its "' + p.tab + '" tab' : '') + '. ' + [says, open].filter(Boolean).join(' '));
  }
  // Which page of Pantheon shows a thing: the "Go to" search's own rules.
  function whichPage(S, p) {
    const F = global.PantheonFinder, q = p.slot.replace(ARTICLE, '').replace(TAIL, '').replace(p.slot === 'pantheon updates' ? /^$/ : /\b(the|my|a|an|page|tab|settings?|of|in|pantheon|for)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const set = F && q ? F.settings(q)[0] : null, all = F && q ? F.places(q) : [], at = all.find(x => x.kind === 'tab' && !x.weak && key(x.label).startsWith(q)) || all[0] || null;
    if (set && (p.more === 'change' || !at)) return say(set.name + ' is under Settings, on the "' + F.SETTINGS_TABS[set.tab] + '" tab.', { go: go('settings', set.tab, 'Open it') });
    if (q === '' && /\bsettings?\b/.test(p.slot)) return say('The button below opens Settings.', { go: go('settings', '', 'Open Settings') });
    if (!at || at.weak) return none('I found no page in Pantheon for "' + p.slot + '".', { asks: ['What can you do?'] });
    return say(at.kind === 'tab' ? at.menu + ' has it, on the "' + at.label + '" tab.' : at.menu + ' has it: ' + PantheonPages.all().find(x => x.id === at.page).does.replace(/^./, c => c.toLowerCase()) + '.', { go: { page: at.page, tab: at.tab || '', key: at.key || '', inside: at.inside || '', label: 'Open it' } });
  }
  function compare(S, p) {
    const a = thing(S, p.slot); if (a.answer) return a.answer;
    const b = thing(S, p.more); if (b.answer) return b.answer;
    const line = r => { const i = look(S, 'get_item', { name: r.name }); return i.criticalChance || i.damage != null ? words(i)[0] : i.abilities ? String(words(i)[1]).replace('At rank 0 it has', r.name + ' at rank 0:') : words(i)[0] || r.name + '.'; };
    return say('Which is better depends on the build, and I can\'t judge that. ' + line(a) + ' ' + line(b), { go: go('omoikane', 'compare', 'Open Compare builds') });
  }
  // (2026-12-27) Words of the game that are no item: [how it is written, what it is]. Kept to what doesn't change with
  // an update: no numbers a balance patch may move.
  const WORDS = [
    ['lich|kuva lich|liches', 'A Kuva Lich is an enemy of your own, made by finishing off a Kuva Larvling. It carries a Kuva weapon; you beat it with the right three Requiem mods on your Parazon, and then take the weapon or convert the Lich.'],
    ['sister|sister of parvos|sisters of parvos', 'A Sister of Parvos is the Corpus counterpart of a Kuva Lich: an enemy of your own that carries a Tenet weapon and is beaten with the right three Requiem mods.'],
    ['kuva weapon|kuva weapons', 'Kuva weapons are stronger versions of Grineer weapons. Each is carried by a Kuva Lich; you get it by beating that Lich.'],
    ['tenet weapon|tenet weapons', 'Tenet weapons are stronger versions of Corpus weapons. Most are carried by a Sister of Parvos; some melee ones are sold by Ergo Glast.'],
    ['riven|rivens|riven mod|riven mods', 'A Riven is a mod for one weapon family with random stats. It starts veiled, shows its weapon once its challenge is done, and can be rolled again for Kuva.'],
    ['kubrow|kubrows', 'A Kubrow is a dog-like companion, bred in the Orbiter\'s incubator.'], ['kavat|kavats', 'A Kavat is a cat-like companion, bred in the Orbiter\'s incubator.'],
    ['warframe|warframes|frame|frames', 'A Warframe is the armoured body you play as. Each has four abilities of its own and a passive.'],
    ['ducat|ducats|orokin ducats', 'Ducats are what Baro Ki\'Teer takes, together with credits. You get them for Prime parts at a Ducat kiosk in a relay.'],
    ['relic|relics|void relic|void relics', 'A relic holds six rewards, mostly Prime parts, and gives one of them when you open it in a Void fissure mission. Refining it with Void Traces makes the rare ones likelier.'],
    ['fissure|fissures|void fissure|void fissures', 'A Void fissure is a mission where you open relics: gather enough Reactant there and your relic gives one of its rewards.'],
    ['vaulted|the vault|prime vault|vault', 'Vaulted means that no relic with that Prime drops now. You can still trade for it, open relics you kept, or wait for Prime Resurgence.'],
    ['mastery rank|mastery', 'Mastery Rank is your account\'s level. It rises with a test once you have enough mastery, which comes from ranking up gear for the first time.'],
    ['steel path|the steel path', 'The Steel Path is the star chart again with much stronger enemies. It opens once the whole star chart is done, and gives Steel Essence.'],
    ['sortie|sorties', 'A Sortie is a daily set of three harder missions with one reward for finishing all three.'], ['archon hunt|archon hunts', 'An Archon Hunt is a weekly set of three hard missions that ends with an Archon and gives an Archon Shard.'],
    ['archon shard|archon shards', 'Archon Shards give a Warframe lasting bonuses. You fit them at the Helminth, up to five on each Warframe.'],
    ['nightwave', 'Nightwave is a season of daily and weekly tasks. They give standing, which gives rewards and credits for its own shop.'], ['helminth', 'The Helminth is the creature in your Orbiter that can take one ability from a spare Warframe and put it on another.'],
    ['incarnon|incarnons|incarnon weapon|incarnon weapons', 'An Incarnon weapon has a second, stronger form that charges as you hit weak points, and upgrades you unlock by challenges.'],
    ['potato|potatoes|orokin reactor|reactor|orokin catalyst|catalyst', 'A "potato" is an Orokin Reactor (for Warframes and companions) or an Orokin Catalyst (for weapons). It doubles the mod capacity.'],
    ['exilus|exilus slot|exilus mod|exilus mods', 'The Exilus slot is an extra mod slot for utility mods. It is opened with an Exilus Adapter.'],
    ['polarity|polarities', 'A polarity is the symbol on a mod and on a slot. When they match, the mod costs about half; when they clash, it costs more. Forma changes a slot\'s polarity.'],
    ['syndicate|syndicates', 'A syndicate is a faction you earn standing with. A higher rank there opens more of its shop; some syndicates dislike others, so gaining with one loses with another.'],
    ['eidolon|eidolons', 'Eidolons are the giant Sentients on the Plains of Eidolon. They come out only at night there.'], ['prime|primes|prime warframe', 'A Prime is a stronger, golden version of a Warframe or weapon, built from parts that come from relics.'],
    ['sentinel|sentinels', 'A Sentinel is a small flying robot companion that follows you, with its own weapon and mods.'], ['amp|amps', 'An Amp is the Operator\'s and Drifter\'s own weapon. It is what breaks an Eidolon\'s shields.'],
    ['invigoration|invigorations', 'An invigoration is a strong bonus for one Warframe that the Helminth offers each week.'], ['necramech|necramechs', 'A Necramech is a heavy war machine you can call on open landscapes.'], ['archwing|archwings', 'An Archwing is a set of wings for flying in space missions and over open landscapes.'],
    ['baro|void trader|the void trader|baro ki teer', 'Baro Ki\'Teer is the Void Trader. He comes to a relay every two weeks for two days and sells rare things for Ducats and credits.']
  ].map(([w, t]) => [new RegExp('^(?:' + w + ')$'), t]);
  const wordOf = t => (WORDS.find(x => x[0].test(String(t || '').replace(/^(the|a|an) /, ''))) || [])[1] || '';
  const glossary = (S, p) => { S.results.push({ name: 'word', args: { name: p.slot }, result: { found: true, inWords: [wordOf(p.slot)], source: 'Pantheon\'s own word list' } }); return say(wordOf(p.slot)); };
  const EXAMPLES = ['When does Baro Ki\'Teer arrive?', 'Where do I get Rhino?', 'What does Serration do?', 'What is Grineer weak to?', 'What do my goals still need?'];
  const CAN = 'I answer basic questions from Pantheon\'s own data: an item\'s numbers, where it drops and who sells it, what you own and still need, what is on in the game now, and which damage a faction is weak to.';
  const help = () => say(CAN, { asks: EXAMPLES.slice() });
  function advice(S, p) {
    const f = mentions(S.ctx, S.q)[0];
    if (f) S.name = f.name;
    const frame = f && f.kind === 'Warframe';
    return none('That takes judgement, and I only look things up. ' + (p.more === 'build' ? 'Next steps has planners that work out builds from what you own.' : 'Next steps weighs what to do from your own account and goals.'),
      { go: p.more === 'build' ? go('omoikane', frame ? 'frame' : 'weapon', 'Open the planner') : go('omoikane', 'next', 'Open Next steps'), asks: f ? ['What is ' + f.name + '?', 'Where do I get ' + f.name + '?'] : [] });
  }
  function card(S) {
    const a = S.about, facts = (a.facts || []).map(f => f.what + ': ' + f.value);
    return facts.length ? say(a.name + '. ' + facts.join('; ') + '.') : none('The card of ' + a.name + ' has no more to tell than it shows.');
  }

  // Each kind: how a tidied question reads (m: the match), and what answers it. The first that fits is taken. fit(m, S,
  // q) gives the answer's parameters, or null when it does not fit after all (the next kinds are then tried).
  const slot = (i, more) => m => ({ slot: m[i], more });
  const GET = '(?:get|farm|find|obtain|acquire|unlock|earn|grind|pick up|collect)', HAVE = '(?:own|have|got|possess|hold)';
  const BE = '(?:is|are|was)';
  const KINDS = [
    ['hello', /^(hi|hello|hey|yo|sup|hiya|howdy|o\/|good (morning|evening|afternoon)|greetings)( there| metis| cephalon)*$/, () => ({}), () => say('Hello. ' + CAN, { asks: EXAMPLES.slice(0, 3) })],
    ['thanks', /^(thanks|thank you|thx|ty|cheers|great|nice|cool|ok|okay|good|perfect|sweet|awesome|got it)( so much| a lot| metis| you| cool| thanks| thx| ty| nice)*$/, () => ({}), () => say('You\'re welcome.')],
    // Asked to do something, or for a reason: neither can be looked up, so a name inside must not be answered instead.
    ['small talk', /^(?:i (?:hate|love|like|miss|think|feel|am (?:bored|tired|sad))|do you (?:like|love|hate|think|feel|want))\b/, () => ({}), () => none('I have no opinions, only Pantheon\'s data. ' + CAN, { asks: EXAMPLES.slice(0, 3) })],
    ['build for me', /^(?:make|build|create|give) (?:me )?(?:a |an |some )?(?:\w+ )?(?:builds?|loadouts?)\b|^(?:rate|judge|improve|optimi[sz]e|review) my\b|^fix my .*\b(?:build|mods|loadout)\b/, () => ({ more: 'build' }), advice],
    ['command', /^(?:delete|remove|sell|buy|equip|claim|cancel|rename|kill|trade|craft me|build me|add|put|unequip|install) (?!price|cost)(.+)$/, (m, S, q) => (/\bmy (account|inventory|arsenal|gear|data)\b/.test(q) ? null : { slot: m[1] }), () => none('I only look things up. I can\'t change, buy or sell anything for you.')],
    ['tradable', /\b(?:tradable|tradeable|untradable|untradeable)\b|^can (?:i|you) (?:trade|sell) /, () => ({}), () => none('I can\'t tell that one. Ask about one thing, such as "can I trade Serration".')],
    ['why', /^(?:why|how come)\b/, () => ({}), () => none('I can\'t tell why; I only look things up in Pantheon\'s own data. ' + CAN, { asks: EXAMPLES.slice(0, 3) })],
    ['word', /^(?:(?:what|who) (?:is|are|does)|explain|define|meaning of|how (?:do|does)) (.+?)(?: mean| work| stand for)?$/, (m, S) => (wordOf(m[1]) && !(m[1] === 'baro' && /^where/.test(S.q)) ? { slot: m[1] } : null), glossary],
    ['help', /^(help|\?*|what (can|do) (you|i) (do|ask|know|answer)( you| here)?|what (questions|things) can (i|you) .*|what can (you|metis) (tell|help|answer|do)( .*)?|who are you|what are you|what is (metis|cephalon metis)|how do(es)? (you|this|metis) work)$/, () => ({}), help],
    ['page', /^(what (am i|are we) (looking at|on|seeing)( .*)?|what (is|does) (this|the) (page|tab|screen|window)( .*)?|where am i|explain this (page|tab)|what is (this|here)|what can i do (here|on this page))$/, () => ({}), page],
    ['which page', /^(?:where (?:do|can|could) i (?:see|view|look at|read|check|track)|which (?:page|tab) (?:has|shows|is for|lists|do i use for)|how do i (?:open|see|view|get to)|open|go to|take me to|where is the (?:page|tab) (?:for|with)) (.+)$|^where is (?:the |my )?(.+?) (?:page|tab)$|^(?:the |my )?(?!this |that )(\w.*?) (?:page|tab)$/, m => ({ slot: m[1] || m[2] || m[3] }), whichPage],
    ['switch', /^(?:change|switch|turn (?:on|off)|enable|disable|set|hide) (?:the |my )?(.+?)(?: (?:on|off))?$/, (m, S) => (whichPage(S, { slot: m[1], more: 'change' }).known === false ? null : { slot: m[1], more: 'change' }), whichPage],
    ['load account', /\b(load|import|link|connect|add|sync|refresh|update)\b.*\bmy (account|inventory|arsenal|gear|data)\b/, () => ({}), () => say('Inventory shows the ways to load your account and to bring it up to date.', { go: go('muninn', 'overview', 'Open Inventory') })],
    ['update', /\bupdate pantheon\b|\bpantheon updates?\b/, () => ({ slot: 'pantheon updates', more: 'change' }), whichPage],
    ['setting', /^(?:where (?:do|can) i|how (?:do|can) i|how to|where to) (?:change|set|switch|turn (?:on|off)|enable|disable|adjust) (.+?)(?: (?:on|off))?$/, slot(1, 'change'), whichPage],
    ['relic vaulted', /^(?:is |are )?((?:lith|meso|neo|axi) [a-z]{1,2}\d{1,3})(?: relics?)? (?:still )?(?:vaulted|unvaulted|in the vault|available|dropping)\b/, slot(1), vaulted],
    ['relic from', /^(?:where|how|farm)\b.*?((?:lith|meso|neo|axi) [a-z]{1,2}\d{1,3})\b|^((?:lith|meso|neo|axi) [a-z]{1,2}\d{1,3})(?: relics?)? (?:farm|location|locations|drop locations?)$/, m => ({ slot: m[1] || m[2] }), relicFrom],
    ['relic', /\b((?:lith|meso|neo|axi|requiem) [a-z]{1,2}\d{1,3}|requiem (?:i|ii|iii|iv))\b(?! .*\bfissure)/, slot(1), relic],
    ['higher', /\b(?:own|have)\b.*\bweapons?\b.*\b(?:higher|more|greater|bigger)\b.*\bmastery(?: rank)?(?: requirement)?\b.*\bthan (?:the )?(.+?)(?: name (?:one|it).*| does| needs)?$/, slot(1), higher],
    ['compare', /^(?:compare |(?:what is )?(?:the )?difference between |which is (?:the )?better |is |what is better |should i use |how does )?(.+?) (?:vs|versus|or|compared? (?:to|with)|better than|and)(?: the)? (.+)$/, (m, S) => {
      if (!/\b(vs|versus|compare|difference|better|or|should i use)\b/.test(S.q)) return null;
      if (CYCLES.some(x => x[1].test(S.q)) || /\b(day|night|warm|cold)\b/.test(S.q)) return null;
      const a = resolve(S, m[1]), b = resolve(S, m[2]);
      return a.item && b.item && a.item.kind === b.item.kind && a.item.kind !== 'Resource' && a.item !== b.item && !a.note && !b.note ? { slot: m[1], more: m[2] } : null;
    }, compare],
    ['compare two', /\b(than|vs|versus|compare)\b/, (m, S, q) => { const two = mentions(S.ctx, q); return two.length === 2 && !/\bmastery\b/.test(q) ? { slot: key(two[0].name), more: key(two[1].name) } : null; }, compare],
    ['farm for', /^what (?:should|do|must|can) i (?:farm|collect|gather|get) (?:for|to (?:build|make|craft)) (?:the |an? |my )?(.+)$/, slot(1), needs],
    // Damage before advice: "best damage against Corpus" is a table, not judgement.
    ['type alone', /^(?:the )?(\w+)(?: damage| element| type)$/, (m, S) => { const t = typeIn(S.ctx, m[1]); return t ? { type: t } : null; }, weak],
    ['weak', /\b(weak|weakness(?:es)?|resist(?:s|ant|ance|ances)?|vulnerable|(?:good|best|strong|effective|bad|better|use|damage|element|works?|bring) .*\b(?:against|vs|versus|for|to|on)|counters?)\b/, (m, S, q) => {
      const f = factionIn(q), t = typeIn(S.ctx, q);
      if (f && (/\b(use|bring|weak|weakness|weaknesses|resist\w*|vulnerable|damage|element|elements|type|types|counters?)\b/.test(q) || t)) return t && /^(is|are|does|do)\b/.test(q) && !/\bbest\b/.test(q) ? { type: t, faction: f } : { faction: f };
      if (t && /\b(damage$|against|vs|versus|weak|resist\w*|good|effective|strong|bad)\b/.test(q) && !mentions(S.ctx, q).length) return { type: t };
      const e = q.match(/^what (?:is|are) (?:the |an? )?(.+?) (?:weak|resistant|vulnerable) (?:to|against)$/) || q.match(/\bweakness(?:es)? of (?:the |an? )?(.+)$/) || q.match(/^what (?:does|do) (?:the |an? )?(.+?) resist$/) || q.match(/^(?:what (?:is|are) )?(?:the |an? )?(.+?) weakness(?:es)?$/)
        || q.match(/^(?:what |which )?(?:is the )?(?:best )?(?:damage|element)(?: type)?(?: is (?:best|good))? (?:against|vs|versus|for) (?:the |an? )?(.+)$/);
      return e ? { slot: e[1].replace(/s$/, '') } : null;
    }, weak],
    ['spare', /\b(spare (prime )?parts?|what (should|can|could) i sell|sell (first|for platinum)|worth selling)\b/, () => ({ more: 'spare' }), price],
    ['least', /\b(?:which|what) (?:mod|part|arcane|shard)s? (?:does|do|adds?|gives?|is|are|can i|should i) (?:the )?(?:least|weakest|worst|remove|swap|drop|replace|take)(?: .*?(?:\bon|\bfrom|\bin) (?:my |the )?(.+))?$|\bweakest mod(?: (?:on|in) (?:my |the )?(.+))?/, m => ({ slot: m[1] || m[2] || '', more: 'least' }), modValue],
    ['adds', /\bwhat (?:does|do) (?:each|every|the) (?:mod|part)s? (?:add|do|give)(?: (?:on|in|to|for) (?:my |the )?(.+))?$/, m => ({ slot: m[1] || '', more: 'each' }), modValue],
    ['advice', /\b(best|good|better|strongest|top|meta|tier list|optimal|recommend\w*|improve)\b.*\b(builds?|mods?|loadouts?|setup|weapons?|warframes?|frames?|arcanes?|companions?|helminth abilit\w+)\b|\b(builds?|loadouts?) .*\b(better|best|improve)\b|\bhow (do|should|would|can) i (mod|build)\b(?! .*\bin the foundry)|\bwhat (mods|arcanes) (should|do) i (put|use|run)\b/, () => ({ more: 'build' }), advice],
    ['next', /\bwhat (should|do|can|shall) i (do|farm|play|level|work on|focus on)( next| now| today| first)?$|\bis .* (worth (?:it|getting|building|farming|buying|using|investing in|having)|any good|good)$|\bshould i (get|buy|farm|use|sell|keep)\b/, () => ({ more: 'next' }), advice],

    ['from baro', /^(?:is|are|does|do) (?:the )?(.+?) (?:come |sold |only )*(?:from|by) baro(?: ki ?teer)?$/, (m, S) => (resolve(S, m[1]).item ? { slot: m[1] } : null), sells],
    ['baro has', /^(?:does|did|has|is) baro(?: ki ?teer)? (?:have|sell|bring|brought|got|selling|bringing) (?:the |an? |any )?(.+)$/, slot(1), baroStock],
    ['baro stock', /\bbaro\b.*\b(have|has|got|sell|sells|selling|bring|brings|bringing|brought|stock|inventory|wares|offer|offers|items)\b|\b(stock|inventory|wares)\b.*\bbaro\b/, () => ({}), baroStock],
    ['baro', /\b(baro|void trader|ki ?teer)\b/, (m, S, q) => ({ more: 'baro', now: /^(is|has|did)\b/.test(q) }), world],
    ['nightwave host', /\b(who|host|hosts|hosting)\b.*\bnightwave\b|\bnightwave\b.*\bhost/, () => ({ more: 'host' }), world],
    ['teshin', /\bteshin|\bsteel path (?:honors|shop|rotation|offer)\b/, () => ({}), teshin],
    ['fissures', /\bfissures?\b/, (m, S, q) => ({ more: 'fissures', hard: /\bsteel path|\bsp\b/.test(q), tier: (q.match(/\b(lith|meso|neo|axi|requiem|omnia)\b/) || [])[1] || '' }), list],
    ['world list', /^(?:what|which|are|any|list|is|how many)?\b.*\b(invasions?|alerts?|incursions?|events?)\b.*$/, (m, S) => (mentions(S.ctx, S.q).length ? null : { more: { i: /^inv/.test(m[1]) ? 'invasions' : 'incursions', a: 'alerts', e: 'events' }[m[1][0]] }), list],
    ['archon shard', /^(?:what |which )?archon shards?(?: is it| is)? (?:this week|now|today|right now)$/, () => ({ more: 'archon' }), world],
    ['sortie', /\bsorties?\b/, () => ({ more: 'sortie' }), world], ['archon', /\barchon hunt\b|\b(which|what|who|this weeks?|current|next)\b.*\barchon\b(?! shard)/, (m, S, q) => (/\bshards?\b/.test(q) && !/hunt|week|drop/.test(q) ? null : { more: 'archon' }), world],
    ['circuit', /\bcircuit\b/, () => ({ more: 'circuit' }), world], ['nightwave', /\bnightwave\b/, (m, S, q) => ({ more: 'nightwave', acts: /\b(acts?|challenges?|tasks?|missions?|left|do)\b/.test(q) }), world], ['darvo', /\bdarvos?\b/, () => ({ more: 'darvo' }), world],
    ['varzia', /\b(varzia|prime resurgence|resurgence)\b/, () => ({ more: 'varzia' }), world], ['calendar', /\b(1999|hex) calendar\b|\bcalendar (season|1999)\b/, () => ({ more: 'calendar' }), world],
    ['weekly', /\bweekly (reset|missions?|tasks?)\b|^when (?:is|are) (?:the )?(?:weekly|weeklies)\b|\bweek (reset|end)s?\b/, () => ({ more: 'weekly' }), world], ['daily', /\b(daily )?reset\b/, () => ({ more: 'daily' }), world],
    ['cycle', /\b(day|night|warm|cold|fass|vome|cycle|weather|time)\b/, (m, S, q) => {
      const c = CYCLES.find(x => x[1].test(q)), want = (q.match(/\b(day|night|warm|cold|fass|vome)\b(?! or)/) || [])[1];
      if (!c && !/^(is it|when is it|when does|how long (until|till|before)|when is) .*\b(day|night|warm|cold|fass|vome)/.test(q)) return null;
      const both = /\b(day|warm|fass|night|cold|vome) (or|and) /.test(q) || /\bchange/.test(q);
      return { more: c ? c[0] : /warm|cold/.test(q) ? 'Orb Vallis' : /fass|vome/.test(q) ? 'Cambion Drift' : 'Plains of Eidolon', want: both ? '' : want || '', now: /^is\b/.test(q) };
    }, cycle],
    ['eidolon hunt', /\b(?:when|how long|time)\b.*\b(?:eidolons?|teralysts?|tridolons?|gantulyst|hydrolyst)\b/, () => ({ more: 'Plains of Eidolon', want: 'night' }), cycle],
    ['cycle of', /^(?:what is )?(?:the )?(?:state of |cycle (?:in|on|of) )?(?:the )?(cetus|plains|plains of eidolon|orb vallis|vallis|cambion drift|cambion|zariman)(?: (?:now|state|cycle|status|faction|right now|time))*$/, (m, S, q) => ({ more: (CYCLES.find(x => x[1].test(q)) || [''])[0], want: '' }), cycle],
    ['world', /\b(what is (on|happening|going on|new|up)|whats happening)\b.*$/, (m, S, q) => (/^what is (on|new|up) (my|the)? ?\w+/.test(q) && !/\b(game|now|today|week)\b/.test(q) ? null : /\bon (my|the) (?!game)/.test(q) ? null : { more: 'all' }), world],

    ['ready when', /^(?:how long (?:until|till|before)|when (?:is|will|does)|is) (?:my |the )?(.+?) (?:be |is )?(?:done|ready|built|finished|finish|complete)(?: building| crafting)?$/, (m, S) => (resolve(S, m[1]).item ? {} : null), foundry],
    ['how to fight', /^how (?:do|can|should|would) (?:i|you|we) (?:solo|beat|kill|fight|defeat|do|cheese|survive|complete|finish)\b/, () => ({}), () => none('I can\'t tell how to play a mission or a fight. ' + CAN, { asks: EXAMPLES.slice(0, 3) })],
    ['unlock helminth', /^how\b.*\b(?:unlock|get)\b.*\bhelminth$/, () => ({ slot: 'helminth' }), glossary],
    ['foundry', /\bfoundry\b(?!.*\b(recipe|cost|page|tab)\b)|\b(what am i|am i|anything) (building|crafting)\b|\bready to claim\b/, () => ({}), foundry],
    ['infused', /\b(?:infused?|helminth abilit\w+|subsumed abilit\w+)\b.*?\b(?:on|in|into|to) (?:my |the )?(.+)$/, slot(1, 'helminth'), gearOf],
    ['helminth', /\bhelminth\b|\binvigorations?\b|\bsecretions?\b|\bsubsumed\b/, (m, S, q) => ({ more: /\brank\b/.test(q) ? 'rank' : /\binvigoration/.test(q) ? 'offers' : /\bsecretion/.test(q) ? 'secretions' : /\bsubsumed\b/.test(q) ? 'subsumed' : 'feed' }), helminth],
    ['shards', /\bshards?\b.*?\b(?:on|in|does) (?:my |the )?(.+?)(?: have)?$|^(?:does|has) (?:my |the )?(.+?) (?:have|got|has)\b.*\bshards?$/, m => ({ slot: m[1] || m[2], more: 'shards' }), gearOf],
    ['forma on', /\bforma\b.*?\b(?:on|in) (?:my |the )?(.+)$|\bforma (?:does|did) (?:my |the )?(.+?) have$/, m => ({ slot: m[1] || m[2], more: 'forma' }), gearOf],
    ['arcanes on', /\barcanes?\b.*?\b(?:on|in) (?:my |the )?(.+)$/, (m, S, q) => (/\b(price|prices|worth|platinum|market|where|sells?)\b/.test(q) ? null : { slot: m[1], more: 'arcanes' }), gearOf],
    ['whose', /^whose (?:ability|power|skill) is (?:the )?(.+)$/, (m, S) => (abilityNamed(S.ctx, m[1]) ? { slot: m[1] } : null), effect],
    ['ability of', /^(?:who|which (?:warframes?|frames?)|what (?:warframes?|frames?)) (?:has|have|uses?|comes? with) (?:the )?(.+)$/, (m, S) => (abilityNamed(S.ctx, m[1]) ? { slot: m[1] } : null), effect],
    ['at rank', /^(?:is|are) my (.+?) (?:max|maxed|max rank|fully (?:ranked|leveled|levelled)|rank 30|level 30)(?: out| yet)?$/, m => ({ slot: m[1], more: 'rank', max: true }), gearOf],
    ['level of', /^what (?:level|rank) is (?:my )(.+)$/, (m, S, q) => (/^(mastery|syndicate|helminth)/.test(m[1]) || syndicateIn(S.ctx, q) ? null : { slot: m[1], more: 'rank' }), gearOf],
    ['my build', /^(?:show |see |list )?my (.+?) (?:build|setup|loadout|mods)$/, (m, S) => (resolve(S, m[1]).item ? { slot: m[1], more: 'mods' } : null), gearOf],
    ['mods on', /\b(?:mods?|what is|whats)\b.*?\b(?:on|in) my (.+)$|\bmods? (?:does|do) my (.+?) have$/, m => ({ slot: m[1] || m[2], more: 'mods' }), gearOf],
    ['rank of', /^(?:what|which) rank (?:is|does) (?:my )(.+?)(?: have)?$|^(?:what is )?my (.+?)s? rank$/, (m, S, q) => { const t = m[1] || m[2]; return /^(mastery|syndicate|helminth)/.test(t) || syndicateIn(S.ctx, q) ? null : { slot: t, more: 'rank' }; }, gearOf],

    ['hostile', /\bhostile\b|\b(?:dis)?(?:hates?|likes?) me\b|\b(which|what) syndicates? .*\b(enem|negative|below)/, () => ({ more: 'hostile' }), account],
    ['is goal', /^is (?:the )?(.+?) (?:one of my|a|on my|in my) goals?\b.*$/, slot(1), goal],
    ['parts missing', /^(?:what|which) (?:parts?|materials|resources|pieces) (?:am i|do i|are|is)(?: still)? (?:missing|need|short of|left)(?: still)? (?:for|to (?:build|make|craft|finish)|of|on) (?:the |my )?(.+)$/, slot(1), needs],
    ['needs how many', /^how many (.+?) (?:does|do|for|to (?:build|craft|make)) (?:the |an? )?(.+?)(?: (?:need|needs|take|takes|cost|costs|require|requires))?$/, (m, S) => { const a = resolve(S, m[1]), b = resolve(S, m[2]); return !/^i\b/.test(m[2]) && a.item && a.item.kind === 'Resource' && a.name !== 'Forma' && b.item && !b.note ? { slot: m[2] } : null; }, recipe],
    ['materials', /^(?:what|which) (?:materials|resources|parts|ingredients) (?:for|does|do) (?:the |an? )?(.+?)(?: (?:need|take|require)s?)?$/, slot(1), recipe],
    ['missing', /\bwhat (?:do i|am i|else do i|do we) (?:still )?(?:need|missing|lack|short of)(?: (?:for|to (?:build|make|craft|finish|get)|of) (?:the |an? |my )?(.+))?$|\bwhat (?:do|does) (?:my )?(?!i\b)(.+?) (?:still )?need(?: .*)?$|^what do i (?:still )?need (?:next|now|most|left)$|\bcan i (?:build|craft|make) (?:the |an? )?(.+)$|^what is (?:left|missing|still needed) (?:for|to (?:build|make|craft|finish)|of) (?:the |my )?(.+)$|^(?:parts|materials|resources|things|stuff) (?:left|missing|needed|still needed) (?:for|on) (?:the |my )?(.+)$|^(?:how |am i )(?:close|far)(?: am i)? (?:to|from) (?:building |finishing |getting )?(?:the |my )?(.+)$/, (m, S, q) => {
      const t = m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || ''; return /mastery/.test(q) ? null : { slot: /^(my )?goals?$/.test(t) ? '' : t };
    }, needs],
    ['goals', /\b(my|list|what) (are my |current |open )?goals?\b|^goals$/, () => ({ more: 'goals' }), account],
    ['build time', /^how long (?:does|do|will|to) (?:it take to (?:build|craft|make) )?(?:the |an? )?(.+?)(?: take(?: to (?:build|craft|make))?| (?:build|craft)(?: time)?)?$|\b(?:build|craft|crafting) time (?:of|for) (?:the )?(.+)$|\bingredients? (?:of|for|in) (?:the |an? )?(.+)$/, (m, S) => { const t = m[1] || m[2] || m[3], x = resolve(S, t); return x.none || !x.item ? null : { slot: t }; }, recipe],
    ['build words', /^(?:the )?(.+?) (?:build|craft|crafting|foundry) time$|^(?:credits|resources|materials) (?:needed|required) (?:for|to (?:build|craft)) (?:the )?(.+)$|^is (?:the )?(.+?) (?:expensive|cheap|hard|costly) to (?:build|craft|make)$/, m => ({ slot: m[1] || m[2] || m[3] }), recipe],
    ['recipe', /\b(?:what (?:does it|do i need|will it|is needed|resources|materials|parts)|how (?:do|can) (?:i|you|we)|how much does it|recipe|cost|costs|resources|materials)\b.*?\b(?:build|craft|make|crafting|building|recipe for|recipe of)\b(?: (?:the|an?|my))? (.+)$|^(?:the )?(.+?) (?:recipe|crafting cost|build cost|materials)$/, m => ({ slot: m[1] || m[2] }), recipe],

    ['use', /\b(?:can|could|may|am) i (?:already )?(?:use|equip|wield|able to use|allowed to use) (?:the |an? )?(.+)$|\bmastery(?: rank)? (?:high enough|enough) (?:to (?:use|equip)|for) (?:the )?(.+)$|\bmeet .*\bfor (?:the )?(.+)$|\b(?:high enough|enough) mastery(?: rank)? (?:for|to (?:use|equip)) (?:the )?(.+)$/, m => ({ slot: m[1] || m[2] || m[3] || m[4], more: 'use' }), mastery],
    ['buy rank', /(?<!mastery )\brank (?:(?:high enough|enough)\b.*)?\b(?:to buy|buy|get|for) (?:the |an? )?(.+?)(?: from .*)?$/, slot(1, 'can'), sells],
    ['level to use', /^what (?:level|rank) (?:do i need|is needed|is required)(?: to be)? (?:for|to (?:use|equip|be able to use)) (?:the |an? )?(.+)$/, slot(1), mastery],
    ['mastery of', /\bmastery\b/, (m, S, q) => { const i = mentions(S.ctx, q.replace(/\bmastery( rank)?\b/g, ' '))[0]; const t = i ? key(i.name) : (q.match(/^(?:the )?(\w.*?) mastery(?: rank)?(?: requirement)?$/) || [])[1] && !resolve(S, q.replace(/ mastery.*$/, '')).none ? q.replace(/ mastery.*$/, '') : (q.match(/\bmastery(?: rank)?(?: requirement)? (?:does|is needed for|do i need for|for|of|to use) (?:the )?(.+?)(?: need| require)?$/) || [])[1]; return t ? { slot: t } : null; }, mastery],
    ['earn mastery', /^(?:how|what)\b.*\b(?:level|raise|increase|gain|farm|get|rank up)\b.*\bmastery\b(?!.*\b(?:need|for|use)\b)/, () => ({ slot: 'mastery' }), glossary],
    ['my rank', /^what (?:rank|level) am i(?: right now| now)?$|^(?:what is )?my (?:rank|level)$/, () => ({ more: 'mastery' }), account],
    ['mastery', /\bmastery\b/, () => ({ more: 'mastery' }), account],
    ['earn standing', /^(?:how|where)\b.*\b(?:get|earn|farm|gain|raise|increase|grind)\b.*\b(?:standing|reputation|rep)\b/, () => ({}), () => none('Pantheon has no list of what earns standing.', { go: go('ebisu', 'standing', 'Open Standing') })],
    ['syndicate', /\b(rank|standing|reputation|rep)\b/, (m, S, q) => { const n = syndicateIn(S.ctx, q); return n && !/\b(sells?|buy)\b/.test(q) ? { more: n } : null; }, syndicate],
    ['standing', /\bstanding\b.*\b(today|left|earn)\b/, () => ({ slot: 'standing' }), whichPage],
    ['standings alone', /^(?:my )?(?:syndicates?|faction) (?:standings?|ranks?|rep|reputation)$/, () => ({ more: 'standing' }), account],
    ['standings', /\b(my|which|what)\b.*\b(standings?|syndicates?|syndicate ranks?)\b/, (m, S, q) => (/\bsells?\b/.test(q) ? null : { more: 'standing' }), account],
    ['money alone', /^(?:my )?(credits|platinum|endo)(?: (?:balance|total|count|amount|left|do i have))?$/, m => ({ more: m[1] }), account],
    ['rivens', /^(?:how many|do i (?:own|have|got)|list|which|what|show)\b.*\brivens?(?: mods?)?\b(?!.*\b(on|for|from)\b)/, (m, S, q) => (/\b(i|my|list|show)\b/.test(q) ? {} : null), rivens],
    ['enough', /\benough\b.*\b(?:for|to (?:build|craft|make|buy)) (?:the |an? )?(.+)$|\bhave everything (?:for|to (?:build|craft|make)) (?:the |an? )?(.+)$/, (m, S, q) => (/\b(mastery|rank)\b/.test(q) ? null : { slot: m[1] || m[2] }), recipe],
    ['money', /^(?:how (?:much|many)|what is|my|do i have|have i|what are|check)\b.*\b(credits?|platinum|endo)\b(?: (?:at|do i|have i|balance|total|got|have|count|left|now).*)?$/, (m, S, q) => (/\b(cost|costs|price|worth|sell|sells|need|for|buy|does)\b/.test(q) || mentions(S.ctx, q).length ? null : { more: m[1].replace(/^credit$/, 'credits') }), account],
    ['unowned', /\b(warframes?|frames|weapons?)\b.*\b(?:do not|not|missing|have not)\b|\b(?:missing|not own)\b.*\b(warframes?|frames|weapons?)\b/, (m, S, q) => (mentions(S.ctx, q).length ? null : { more: /frame/.test(m[1] || m[2]) ? 'warframes' : 'weapons' }), unowned],
    ['all gear', /^(?:do i (?:have|own)|have i got|am i missing) (?:all|every|any)(?: of)?(?: the)? (prime )?(warframes?|frames?|weapons?)$/, m => ({ more: /frame/.test(m[2]) ? 'warframes' : 'weapons', prime: !!m[1] }), unowned],
    ['count gear', /\b(how many|list|which|what|show|all)\b.*\b(warframes?|frames|weapons?|guns)\b.*(\b(own|have|got|mine)\b|$)/, (m, S, q) => (/\b(my|i|mine)\b/.test(q) && !mentions(S.ctx, q).length ? { more: /frame/.test(m[2]) ? 'warframes' : 'weapons', list: !/^how many/.test(q) } : null), account],
    ['count', new RegExp('^how (?:many|much) (.+?) (?:do i|have i|did i|i) (?:still |currently )?' + HAVE + '\\b.*$'), slot(1), count],
    ['my resource', /^my (.+)$|^got enough (.+)$/, (m, S) => { const r = resolve(S, m[1] || m[2]); return r.item && /^(Resource|Mod|Arcane)$/.test(r.item.kind) ? { slot: m[1] || m[2] } : null; }, count],
    ['item count', /^(?:my )?(.+?) (?:count|total|amount)$/, (m, S) => (resolve(S, m[1]).item ? { slot: m[1] } : null), count],
    ['count of', /^how many (.+)$/, (m, S, q) => { if (/\b(cost|costs|ducats|does|need|needs|places|for)\b/.test(q)) return null; const t = resolve(S, m[1]); return t.item && /^(Resource|Mod|Arcane)$/.test(t.item.kind) ? { slot: m[1] } : null; }, count],
    ['owned', /^(?:do i |did i |have i )?(?:already )?(?:got|own|have) (?!any\b|to\b)(?:the |an? )?(.+?)(?: yet| already)?$|^(.+?) owned$|^(?:did|have) i (?:already |ever )?(?:get|got|gotten|build|built|craft|crafted) (?:the |an? )?(.+?)(?: yet| already)?$/, (m, S) => { const t = m[1] || m[2] || m[3], r = resolve(S, t); return r.item && !/^(Mod|Resource|Arcane)$/.test(r.item.kind) && !/ (builds?|parts?|blueprints?|set)$/.test(t) && !/\b(rank|mastery|standing|enough)\b/.test(t) ? { slot: t } : null; }, own],
    ['am missing', /^am i missing (?:the |an? )?(.+)$/, (m, S) => (resolve(S, m[1]).item ? { slot: m[1] } : null), own],
    ['own', new RegExp('^(?:do|did|have) i (?:already |still |currently |even )?(?:' + HAVE + ')?(?: got)? ?(?:the |an? |any )?(.+)$|^is (?:the )?(.+?) (?:mine|in my (?:arsenal|inventory)|owned)$'), (m, S, q) => { const t = m[1] || m[2]; return new RegExp('\\b' + HAVE + '\\b').test(q) || m[2] ? { slot: t.replace(/ builds?$/, ' build') } : null; }, (S, p) => (/ build$/.test(p.slot) ? buildsOf(S, { slot: p.slot.replace(/^builds? (for|on) /, '').replace(/ build$/, '') }) : own(S, p))],
    ['builds', /\bbuilds?\b.*?\b(?:for|on|of) (?:my |the )?(.+)$|^(?:list |what are |which are )?my (.*?) ?builds?$|\bwhat builds do i have$/, m => ({ slot: m[1] || m[2] || '' }), buildsOf],

    ['vaulted', /^(?:is|are|has) (?:the )?(.+?) (?:been )?(?:in the (?:prime )?vault|vaulted|unvaulted)\b.*$/, slot(1), vaulted],
    ['still there', /^(?:is|are) (?:the )?(.+?) (?:still )?(?:obtainable|available|farmable|gettable|in rotation)(?: now| right now| today)?$/, (m, S) => (/ prime\b/.test(m[1]) && !resolve(S, m[1]).none ? { slot: m[1], more: 'open' } : null), vaulted],
    ['vaulted short', /^(?:vaulted|unvaulted) (.+)$|^(.+?) (?:vaulted|unvaulted|vault status|vault)$/, (m, S) => { const t = (m[1] || m[2]).replace(/^(?:what|when) .*$/, ''); return t && !resolve(S, t).none ? { slot: t } : null; }, vaulted],
    ['nth ability', /^(?:what (?:is|does) )?(?:the )?(.+?)(?: prime)? (1|2|3|4|first|second|third|fourth|1st|2nd|3rd|4th|ultimate|ult)(?: ability| power| skill)?(?: do| does)?$/, (m, S) => { const it = mentions(S.ctx, m[1])[0]; return it && it.kind === 'Warframe' && key(it.name) === key(resolve(S, m[1]).name) ? { slot: key(it.name.replace(/ Prime$/, '')), more: m[2] } : null; }, nth],
    ['abilities', /\babilit(?:y|ies)\b|\bpowers\b/, (m, S, q) => { const i = mentions(S.ctx, q)[0]; const t = i ? key(i.name) : (q.match(/\babilities (?:does|of|for) (?:the )?(.+?)(?: have)?$/) || q.match(/^(?:what are )?(?:the )?(.+?) (?:four |4 )?abilities$/) || [])[1]; return t ? { slot: t.replace(/^what are /, '') } : null; }, abilities],
    ['fact', new RegExp('\\b(' + FACTS.map(f => '(?:' + f[0] + ')').join('|') + ')\\b'), (m, S, q) => {
      const f = FACTS.find(x => new RegExp('\\b(?:' + x[0] + ')\\b').test(q)); if (!f || /\b(where|drop|drops|farm|sells?|increase|mod|mods)\b/.test(q)) return null;
      const rest = q.replace(new RegExp('\\b(?:' + f[0] + ')\\b'), ' ').replace(/\s+/g, ' ').trim(), i = mentions(S.ctx, rest)[0];
      const t = i ? key(i.name) : (rest.match(/\b(?:of|on|does|has|for) (?:the |my |an? )?(.+?)(?: have| got| do)?$/) || rest.match(/^(?:what is )?(its|the \w.*)$/) || [])[1];
      return t ? { slot: t.replace(/^its$/, 'it'), more: f[2] } : null;
    }, fact],
    ['price check', /^(?:price check|pc)(?: on| for)? (?:the |an? )?(.+)$/, slot(1), price],
    ['price', /\b(?:worth|going for|price|prices|platinum|sell for|sells? at|trade for|market)\b/, (m, S, q) => {
      const t = (q.match(/^(?:what is|how much is|how much platinum is|is) (?:the |an? |my )?(.+?) (?:worth|selling for|going for|on the market)\b/) || q.match(/\b(?:price|prices|worth|platinum) (?:of|for|is) (?:the |an? |my )?(.+?)(?: on the .*| worth| right now| now)?$/) || q.match(/\bhow much (?:platinum )?(?:does|do|can i (?:sell|get for)|for) (?:the |an? |my )?(.+?) (?:sell for|cost|go for|for|trade for)\b/) || q.match(/^(?:the )?(.+?) (?:price|worth|market price|platinum price)$/) || [])[1];
      return t ? { slot: t } : null;
    }, price],
    ['get for', /^how much (?:platinum )?(?:can|could|would|do) i get for (?:the |an? |my )?(.+)$/, slot(1), price],
    ['does sell', /^(?:does|do|can|is) (?:the )?(.+?) (?:sell|sells|offer|have|sold (?:by|at)) (?:the |an? )?(.+)$/, (m, S) => { const a = syndicateIn(S.ctx, m[1]), b = syndicateIn(S.ctx, m[2]); return a && oneName(a) === oneName(m[1]) ? { slot: m[2], from: a } : b && oneName(b) === oneName(m[2]) && / sold /.test(S.q) ? { slot: m[1], from: b } : null; }, sells],
    ['shop alone', /^(?:the )?(.+?) (?:shop|store|wares|offerings|stock)$/, (m, S) => { const n = syndicateIn(S.ctx, m[1]); return n && oneName(n) === oneName(m[1]) ? { more: n } : null; }, shopOf],
    ['shop', /^what (?:does|do|can i (?:buy|get) (?:from|at)|is sold (?:by|at)) (.+?)(?: (?:sell|offer|have))?$/, (m, S) => { const n = syndicateIn(S.ctx, m[1]); return n && oneName(n) === oneName(m[1]) ? { more: n } : null; }, shopOf],
    ['sells', /^(?:who|which|what)(?: \w+){0,2} (?:sells?|offers?) (?:the |an? )?(.+)$|\bwhere (?:(?:do|can|could) (?:i|you|we)|to) buy (?:the |an? )?(.+)$|\bwhere (?:is|are) (?:the |an? )?(.+?) sold$/, m => ({ slot: (m[1] || m[2] || m[3]).replace(/ and (?:is|can|do) .*$/, '') }), (S, p) => (/^(relics?|enem\w+|missions?|bount\w+)$/.test(p.kind || '') ? where(S, p) : sells(S, p))],
    ['can buy', /\b(?:can|could|may) i (?:buy|afford|purchase) (?:the |an? )?(.+?)(?: from .*| yet| now)?$/, slot(1, 'can'), sells],
    ['what drops from', /^what (?:does|do|can) (?:the |an? )?(.+?) drop$|^(?:what|which)(?: \w+)? drops? (?:from|in|on) (.+)$|^(.+?) drop table$/, () => ({}), () => none('The drop tables Pantheon holds have no enemy or mission by that name, or more than one. Try its full name, or ask where a thing drops.', { go: go('mimir', '', 'Open Look up') })],
    ['drops', /^(?:does|do|can) (?:the |an? )?(.+?) (?:drop|give|reward)s? (?!from\b|in\b|on\b)(?:the |an? )?(.+)$/, m => ({ slot: m[2], more: m[1] }), where],
    ['has prime', /^(?:does|is) (?:there )?(?:an? )?(.+?) (?:have|got) an? prime(?: version| variant)?(?: yet)?$/, (m, S) => { const r = resolve(S, m[1]); return r.item ? { slot: key(r.name) } : null; }, hasPrime],
    ['forma needed', /^how many forma\b.*\b(?:need|needs|take|takes|require|requires)\b/, () => ({}), () => none('How many Forma a thing needs depends on the build you put on it, so I can\'t tell.')],
    ['cost', /^(?:the )?(.+?) costs?$|\bhow (?:much|many)(?: (?:platinum|credits|standing|ducats))? (?:does|do|is|are|for) (?:the |an? )?(.+?)(?: costs?| in platinum| in credits| in the market)*$|\b(?:cost|price) of (?:the |an? )?(.+)$/, m => ({ slot: m[1] || m[2] || m[3], more: '', cost: true }), sells],
    ['drop from', /\bdrop (?:chance|rate)s? (?:of|for) (?:the |an? )?(.+?) (?:from|in|on|by) (?:the |an? )?(.+)$|\bdo(?:es)? (?:the |an? )?(.+?) drop (?:from|in|on) (?:the |an? )?(.+)$/, m => ({ slot: m[1] || m[3], more: m[2] || m[4] }), where],
    ['where', new RegExp('\\b(?:(?:where|how) )?(?:do|can|could|would|should|to|else)(?: (?:i|you|we|one))?(?: (?:still|best|even|go to))? ?' + GET + ' (?:the |an? |some |more )?(.+)$|\\bwhere (?:does|do) (?:the |an? )?(.+?) (?:drop|come|spawn)\\b.*$|\\b(?:what|which|who)(?: \\w+){0,2} (?:drops?|gives?|contains?|holds?|rewards?) (?!(?:chance|rate|location|table|source)s? )(?:the |an? )?(.+)$|\\b(?:what|which) relics? (?:has|have|is|are)(?: for| in)? (?:the |an? )?(.+)$|^(.+?) relics?$'
      + '|^(?:what|which) (?:planet|place|mission|node|boss|enemy)s? (?:has|have|is|are|for|gives?|drops?) (?:the |an? )?(.+)$|^(?:where (?:is|are) )?(?:the )?(.+?) parts?(?: locations?| drops?| farm)?$'
      + '|\\b(?:drop (?:chance|rate|location|table|source)s?|location|source)s? (?:of|for) (?:the |an? )?(.+)$|^(?:the )?(.+?) (?:drop (?:chance|rate|location)s?|drops?|farm|farming|location|locations|source|chance|chances|odds)$|^where (?:is|are) (?:the |an? )?(.+?)(?: found| located| from)?$|^(?:what is )?(?:the |an? )?(?:best |good |easiest |fastest )*(?:place|way|spot|mission|node|farm|location)s? (?:for|to ' + GET + ')(?: farming| getting)? (?:the |an? )?(.+)$|^' + GET + ' (?:the |an? )?(.+)$'),
      m => ({ slot: m.slice(1).find(Boolean) }), where],
    ['effect', /^what (?:does|do) (?:the |an? )?(.+?) (?:do|give|add|increase|affect)\b.*$|^(?:what is the )?effects? of (?:the |an? )?(.+)$|^how does (?:the |an? )?(.+?) work$/, m => ({ slot: m[1] || m[2] || m[3] }), effect],
    ['about', /^what (?:is|are) (?:the |an? )?(.+)$|^(?:what (?:should|do|can) (?:i|you) know about|tell me about|about|info(?:rmation)? (?:on|about)|describe|explain|stats (?:of|for)|search(?: for)?|look up) (?:the |an? )?(.+)$|^(.+?) (?:stats|info)$/, (m, S) => {
      const t = m[1] || m[2] || m[3], r = resolve(S, t);
      // A longer sentence with no name in it is not a question about a thing: it falls through to "I can't answer that".
      return r.none && !r.near.length && t.split(' ').length > 3 ? null : { slot: t };
    }, effect]
  ];
  // The kinds about enemies, places, trading and quests come before the ones about items: they fit only a name their
  // own tables hold.
  const PLACES = global.PantheonMetisPlaces ? global.PantheonMetisPlaces.kinds({ key, n0, word, andList, some, say, none, go, look, thing, resolve, weak, wordOf, IT, ARTICLE, apart }) : { list: [], again: () => null, foe: () => null };
  KINDS.splice(KINDS.findIndex(k => k[0] === 'build for me'), 0, ...PLACES.list);
  const BY = new Map(KINDS.map(k => [k[0], k[3]]));

  // The kind a tidied question is of: { id, p } or null.
  function route(S, q) {
    for (const [id, re, fit] of KINDS) {
      const m = q.match(re);
      if (!m) continue;
      const p = fit(m, S, q);
      if (p) return { id, p };
    }
    return null;
  }
  // The part of a thing named in the words, when the drop tables know it: "nova chassis".
  function partIn(S, q, name) {
    const hit = PARTS.map(x => key(name + ' ' + x.replace(/ Blueprint$/, ''))).find(n => (' ' + q + ' ').includes(' ' + n + ' '));
    const r = hit ? resolve(S, hit) : null;
    return r && !r.none && !r.item ? hit : '';
  }
  // Words beside a name that ask for no more than what the thing is; and those that ask where it is got.
  const FILLER = /\b(stats?|details?|info|everything|all|about|on|the|a|an|mod|arcane|warframe|weapon|effects?|skills|abilities|tell|me|is|what|can|do|does|for|at|max|rank)\b/g;
  const WHERE = /\b(where|farm|farming|drops?|looking for|(?:one|someone|people|you) (?:still )?(?:get|farm))\b/;
  const FOLLOW = /^(?:and|or|but)?\s*(?:what about|how about|and|same for|same with|now for|what of)\s+(?:the |for |my |on |with )?(.+)$/;
  function answer(question, ctx, opts) {
    let q = tidy(typeof question === 'string' ? question : '');
    const text0 = typeof question === 'string' ? question : '', o = opts || {}, c = ctx || {}, before = o.before || null, about0 = o.about || null, pg = c.page || {};
    const S = { ctx: c, q, results: [], name: '', about: about0, it: (about0 && about0.name) || (before && before.name) || pg.item || (pg.card && pg.card.open && pg.card.open.name) || '' };
    // "Soma p" is Soma Prime.
    const primes = indexOf(c).by; q = S.q = q.replace(/\b([a-z]+) p(?= |$)/g, (m, a) => (primes.has(a + ' prime') ? a + ' prime' : m));
    let hit = null, out = null;
    try {
      // "Her parts", "does she have a prime": the thing asked about before.
      const it = S.it ? key(S.it) : '';
      if (it) q = S.q = q.replace(/\b(?:her|his) (?=\w)/g, it + ' ').replace(/\b(?:she|he|her|him)\b/g, it);
      // "And its Prime?", "what about Rhino?": the last question again, about the other thing.
      // A name or faction alone with a question mark ("mesa?") asks the same of it.
      const alone = before && /\?\s*$/.test(text0) && q.split(' ').length < 4 && ((before.id === 'weak' && factionIn(q)) || resolve(S, q).item);
      const f = q.match(FOLLOW) || (before && (ITS_PRIME.test(q) || alone) ? [q, q] : null);
      if (f && before && before.id && BY.has(before.id)) {
        const same = PLACES.again(S, before.id, before.p || {}, f[1]);
        const cyc = CYCLES.find(x => x[1].test(f[1])), fac = factionIn(f[1]);
        if (same) hit = { id: before.id, p: same };
        else if (before.id.startsWith('cycle') && cyc) hit = { id: before.id, p: Object.assign({}, before.p, { more: cyc[0] }) };
        else if (before.id === 'weak' && fac) hit = { id: 'weak', p: { faction: fac } };
        else if (before.p && before.p.slot != null && !resolve(S, f[1]).none) hit = { id: before.id, p: Object.assign({}, before.p, { slot: f[1] }) };
      }
      if (!hit) hit = route(S, q);
      // "Crit chance?", "how many do I have", "and its fire rate": the number or count of the thing asked about before.
      if (S.it && (!hit || hit.id === 'fact' || hit.id === 'count' || hit.id === 'where')) {
        const bare = (f ? f[1] : q).replace(/^(what is|the|its|it|my) /, '').trim(), num = FACTS.find(x => new RegExp('^(?:' + x[0] + ')$').test(bare));
        if (num) hit = { id: 'fact', p: { slot: it, more: num[2] } };
        else if (/^how many (do i|have i)( have| own| got)*$/.test(q)) hit = { id: 'count', p: { slot: it } };
        else if (/^(parts|drops?|location)$/.test(bare)) hit = { id: 'where', p: { slot: it } };
      }
      if (!hit && f) hit = route(S, f[1]);
      if (!hit && q && WHERE.test(q)) { const m = mentions(c, q); if (m.length === 1) hit = { id: 'where', p: { slot: partIn(S, q, m[0].name) || key(m[0].name) } }; }
      // A name and nothing else, or a name inside a question no rule knows: what is known of it.
      if (!hit && q && abilityNamed(c, q)) hit = { id: 'effect', p: { slot: q } };
      if (!hit && q) {
        const whole = resolve(S, q), m = mentions(c, q);
        if (!whole.none && (whole.item || whole.name) && q.split(' ').length <= 6 && (m.length < 2)) {
          const only = key(whole.name) === q || whole.note || key(whole.name) === q.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
          hit = { id: 'about', p: { slot: whole.note ? q : key(whole.name) } };
          if (!only) S.unsure = true;
        } else if (m.length && partIn(S, q, m[0].name)) {
          // "How rare is Boar Prime Stock": the part, not the thing it belongs to.
          hit = { id: 'where', p: { slot: partIn(S, q, m[0].name) } };
        } else if (m.length) { hit = { id: 'about', p: { slot: key(m[0].name) } }; S.unsure = true; }
        else if (whole.none && whole.near.length && q.split(' ').length < 4) out = thing(S, q).answer;
      }
      if (hit && hit.id === 'about' && about0 && about0.kind !== 'item' && about0.kind !== 'ware' && (about0.facts || []).length && resolve(S, hit.p.slot || '').none) out = card(S);
      if (!hit && !out && about0) out = card(S);
      if (hit && !out) out = BY.get(hit.id)(S, hit.p);
    } catch (e) { out = none('Something went wrong inside Pantheon while looking that up.'); hit = null; }
    if (!out) out = none(q ? 'I can\'t answer that one. ' + CAN : 'Type a question.', { asks: EXAMPLES.slice(0, 3) });
    const text = (S.unsure && out.known !== false ? 'I\'m not sure what you are asking about ' + (S.name || 'that') + ', so here is what I know of it. ' : '') + out.text;
    // Not sure what was meant: the likely questions about it, to press.
    if (S.unsure && out.known !== false && S.name) out.asks = ['Where do I get ' + S.name + '?', S.ctx.has && S.ctx.has.account ? 'Do I own ' + S.name + '?' : '', 'What does it take to build ' + S.name + '?', 'What is ' + S.name + ' worth?'].filter(Boolean);
    return { question: text0, answer: text.trim(), results: S.results, known: out.known !== false, asks: (out.asks || []).slice(0, 5), go: out.go || null,
      understood: hit && (S.name || !before) && BY.has(hit.id) && out.known !== false ? { id: hit.id, p: hit.p, name: S.name } : hit && !S.it ? { id: hit.id, p: hit.p, name: S.name } : before && { id: before.id, p: before.p, name: S.name || before.name }, check: { looseNumbers: [], noLookup: !S.results.length, notLookedUp: [], warning: '' }, seconds: 0, model: '', basic: true, followsUp: !!(before && hit) };
  }

  // The question put in the box when "Ask about this" is pressed: one these rules can answer.
  function starter(about) {
    const n = about && about.name;
    if (!n) return '';
    return about.kind === 'build' ? 'What does each mod add on ' + n + '?' : about.kind === 'goal' ? 'What do I still need for ' + n + '?' : about.kind === 'ware' ? 'Can I buy ' + n + '?' : about.kind === 'mission' ? 'What did I get from this mission?' : 'What should I know about ' + n + '?';
  }

  const api = { answer, starter, tidy, resolve, mentions, apart, key, EXAMPLES, KINDS: KINDS.map(k => k[0]) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonMetisBasic = api;
})(typeof window !== 'undefined' ? window : globalThis);
