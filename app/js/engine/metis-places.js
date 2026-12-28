// Pantheon engine: Cephalon Metis' built-in answers about enemies, places, trading and quests (2026-12-27). Pure
// functions, a part of engine/metis-basic.js, which puts these kinds of question among its own.
// Everything told comes from tables Pantheon ships or holds: the drop tables read the other way round (what one enemy or
// mission gives), DE's star chart, the wiki's enemies, quests and Junctions with the account's own state (PantheonUnlocks),
// and the trading rule the trade lists use. A name none of them has is left to the other kinds, and in the end to
// "I can't answer that one".
// Tests: tests/js/metis-places.tests.js.
//
// kinds(H) -> { list: [[id, pattern, fit, answer]], as KINDS in metis-basic.js; again(S, id, params, name) -> the params
// of the same question about another name, or null; foe(S, name) -> the enemy meant, or null }. H: the helpers of that file (see its end).
// ctx, besides what metis-basic.js names (each may be missing: its questions are then not answered):
//   foes() -> [{ name, faction, type, planets: [], missions: [], health, shield, armor }]  (the wiki's enemies)
//   nodes() -> [{ name, planet, mission, faction, low, high }]  (the star chart)
//   given() -> Map key -> { name, kind: 'Enemy' | 'Mission', where, rows: [{ item, chance, rotation }] }
//   unlocks() -> PantheonUnlocks.evaluate()'s result; quests() -> { name: { quests, previous, gives, reward } }
//   planetResources() -> { planet: [name] }; tradable(name) -> true, false or null (no such item);
//   missionTypes() -> [name].
'use strict';

(function (global) {
  function kinds(H) {
    const { key, n0, word, andList, some, say, none, go, look, thing, resolve, weak, wordOf, IT, ARTICLE, apart } = H;
    // One table of the context, read once per question.
    const call = (S, name, empty) => {
      const had = S.tables || (S.tables = {});
      if (!(name in had)) { try { had[name] = (S.ctx[name] && S.ctx[name]()) || null; } catch (e) { had[name] = null; } }
      return had[name] || empty;
    };
    const pct = c => Math.round(Number(c) * 100) / 100 + '%';
    const bare = s => key(s).replace(/^(?:my|an?|the) /, '').replace(/^(?:the|lt|lieutenant) /, '');
    const note = (S, name, list, source) => S.results.push({ name, args: { name: S.name }, result: { found: true, inWords: list, source } });

    // ---------- Names ----------
    // The one of a list a player means: its name, its whole words ("teralyst" is Eidolon Teralyst; pick: what to prefer
    // when several fit), or one misspelt letter (two in a long name). null when it is none of them, or not clear which.
    function find(list, slot, pick) {
      const k = bare(slot).replace(/ (boss|enemy|quest|node|mission)$/, '').replace(/ s$/, '');
      if (k.length < 3) return null;
      const one = k.replace(/s$/, ''), names = list.map(x => [bare(x.name), x]);
      const exact = names.find(n => n[0] === k) || names.find(n => n[0] === one || n[0].replace(/s$/, '') === one);
      if (exact) return exact[1];
      const part = names.filter(n => (' ' + n[0] + ' ').includes(' ' + k + ' ') || (' ' + n[0] + ' ').includes(' ' + one + ' '));
      if (part.length) {
        // Several fit: the preferred ones, then the one the others are kinds of ("Captain Vor", "Janus Captain Vor"),
        // then the only one that ends in the words. Else it is not clear which, and none is taken.
        const some = pick && part.some(n => pick(n[1])) ? part.filter(n => pick(n[1])) : part, ends = some.filter(n => n[0].endsWith(' ' + k));
        const base = some.filter(b => some.every(n => n[0].includes(b[0])));
        const hit = some.length === 1 ? some[0] : base.length === 1 ? base[0] : ends.length === 1 ? ends[0] : null;
        return hit && (k.length > 3 || (pick && pick(hit[1]))) ? hit[1] : null;
      }
      if (k.length < 5) return null;
      const near = names.map(n => [apart(k, n[0], k.length < 9 ? 1 : 2), n[1]]).filter(n => n[0] <= (k.length < 9 ? 1 : 2)).sort((a, b) => a[0] - b[0]);
      return near.length && (near.length === 1 || near[0][0] < near[1][0]) ? near[0][1] : null;
    }
    const slotOf = (S, s) => (IT.test(String(s || '').trim()) ? S.it : s);
    // An item's own name wins over an enemy's or a place's ("Rhino", "War").
    const isItem = (S, s) => { const r = resolve(S, s); return !!(r.item && !r.note && key(r.name) === key(s).replace(ARTICLE, '')); };
    const isBoss = f => /boss/i.test(f.type || '') && (f.missions || []).some(m => /assassination/i.test(m));
    const isPlanet = (S, s) => call(S, 'nodes', []).some(n => key(n.planet) === bare(s));
    function foeOf(S, slot) {
      const s = slotOf(S, slot); if (!s || isItem(S, s) || isPlanet(S, s)) return null;
      const f = find(call(S, 'foes', []), s, isBoss);
      if (f) return f;
      // An enemy only the drop tables name.
      const g = find([...call(S, 'given', new Map()).values()].filter(x => x.kind === 'Enemy'), s);
      return g ? { name: g.name, faction: '', type: '', planets: [], missions: [] } : null;
    }
    function nodeOf(S, slot, sure) {
      const s = slotOf(S, slot); if (!s || isPlanet(S, s) || (!sure && isItem(S, s))) return null;
      const list = call(S, 'nodes', []), planets = new Set(list.map(n => key(n.planet)));
      // "Apollo Lua", "Hepit in the Void": the planet beside the name.
      const w = bare(s).split(' ').filter(x => !planets.has(x) && x !== 'on' && x !== 'in' && x !== 'the').join(' ');
      return w ? find(list, w) : null;
    }
    const planetIn = (S, q) => [...new Set(call(S, 'nodes', []).map(n => n.planet))].concat(Object.keys(call(S, 'planetResources', {}))).find(p => (' ' + q + ' ').includes(' ' + key(p) + ' ')) || '';
    // What the drop tables give for an enemy or a node.
    // An enemy the tables give a longer name ("Lieutenant Lech Kril") counts when only one has it. "Region Resource" is
    // the tables' word for whatever the planet has, so it is left out; a line twice is told with its better chance.
    function rowsOf(S, name) {
      const all = call(S, 'given', new Map()), k = key(name);
      let g = all.get(k);
      if (!g && k.length > 4) { const near = [...all.values()].filter(x => x.kind === 'Enemy' && (' ' + key(x.name) + ' ').includes(' ' + bare(name) + ' ')); if (near.length === 1) g = near[0]; }
      if (!g) return null;
      const best = new Map();
      for (const r of g.rows) { const id = r.item + '|' + r.rotation, was = best.get(id); if (!/^(\d+ )?Region Resource$/.test(r.item) && (!was || r.chance > was.chance)) best.set(id, r); }
      return best.size ? Object.assign({}, g, { rows: [...best.values()] }) : null;
    }
    const nodeNames = f => (f.missions || []).map(m => String(m).replace(/ \(Node\)$/i, '').replace(/\//g, ', ')).filter(m => !/^assassination$/i.test(m));
    // Where a boss is fought: its star chart nodes.
    const homes = (S, f) => call(S, 'nodes', []).filter(n => nodeNames(f).some(m => key(m) === key(n.name)) && (!f.planets.length || f.planets.some(p => key(p) === key(n.planet))));

    // ---------- What an enemy or a place gives ----------
    const rowText = r => r.item + (r.rotation ? ' (rotation ' + r.rotation + ')' : '') + ' ' + pct(r.chance);
    function gives(S, p) {
      const f = p.foe, n = p.node; S.name = (f || n).name;
      // "Which arcanes does it drop": only those.
      const kindOf = r => (/ Relic$/.test(r.item) ? 'relic' : / Blueprint$/.test(r.item) ? 'blueprint' : String((resolve(S, key(r.item.replace(/^[\d,.]+ /, ''))).item || {}).kind || '').toLowerCase());
      const only = g => (g && p.only ? Object.assign({}, g, { rows: g.rows.filter(r => kindOf(r) === p.only) }) : g), full = g => (g && g.rows.length ? g : null);
      const out = [], own = full(only(rowsOf(S, S.name))), nothing = p.only ? 'no ' + p.only + 's' : 'nothing', src = 'the drop tables Pantheon holds';
      const list = (g, max) => { const rows = g.rows.slice().sort((a, b) => b.chance - a.chance); return rows.slice(0, max).map(rowText).join('; ') + (rows.length > max ? '; and ' + n0(rows.length - max) + ' more' : '') + '.'; };
      if (n) {
        if (!own) return none('The drop tables Pantheon holds list ' + (p.only ? nothing : 'no rewards') + ' for ' + n.name + ', ' + n.planet + '.');
        note(S, 'place', own.rows.map(rowText), src);
        return say('The mission ' + n.name + ', ' + n.planet + (n.mission ? ' (' + n.mission + ')' : '') + ' can give ' + list(own, 8), { go: go('mimir', '', 'Open Look up') });
      }
      // A boss' Warframe parts are the mission's reward, not the boss' own drop: both are told, each as what it is.
      for (const h of homes(S, f).slice(0, 2)) { const g = full(only(rowsOf(S, h.name))); if (g && /assassination/i.test(h.mission || '')) { out.push('The mission it is fought in, ' + h.name + ' (' + h.planet + '), gives ' + list(g, 5)); note(S, 'place', g.rows.map(rowText), src); } }
      if (own && own.kind === 'Enemy') { out.push(f.name + ' itself can drop ' + list(own, 6)); note(S, 'enemy', own.rows.map(rowText), src); }
      return out.length ? say(out.join(' '), { go: go('mimir', '', 'Open Look up') }) : none('The drop tables Pantheon holds list ' + nothing + ' for ' + f.name + '.');
    }
    // Several bosses of one mission ("the Hyena Pack"): that mission.
    function pack(S, s) {
      const k = bare(s).replace(/ pack$/, '').replace(/s$/, ''); if (k.length < 4) return null;
      const at = call(S, 'foes', []).filter(f => isBoss(f) && (' ' + key(f.name) + ' ').includes(' ' + k + ' ')).map(f => homes(S, f)[0]);
      return at.length > 1 && at.every(n => n && n === at[0]) ? at[0] : null;
    }
    const giver = (S, slot) => { const s = String(slotOf(S, slot) || '').replace(/^(?:the )?(?:enemy|boss|mission|node) /, ''), f = foeOf(S, s), n = f && key(f.name) === bare(s) ? null : nodeOf(S, s); return n && (!f || key(n.name) === bare(s)) ? { node: n } : f ? { foe: f } : pack(S, s) ? { node: pack(S, s) } : null; };
    // "Does Jackal drop Rhino Systems?"
    function givesThat(S, p) {
      const r = thing(S, p.item); if (r.answer) return r.answer;
      const g = giver(S, p.from), who = g.foe || g.node, sets = [[who.name, rowsOf(S, who.name)]].concat(g.foe ? homes(S, g.foe).map(h => ['the mission ' + h.name, rowsOf(S, h.name)]) : []);
      const want = key(r.name), hits = [];
      for (const [from, s] of sets) for (const x of (s && s.rows) || []) if (key(x.item) === want || key(x.item) === want + ' blueprint' || (r.item && /^(Warframe|Weapon)$/.test(r.item.kind) && key(x.item).startsWith(want + ' ') && !/^prime\b/.test(key(x.item).slice(want.length + 1)))) hits.push(x.item + ' from ' + from + ', ' + pct(x.chance) + (x.rotation ? ' (rotation ' + x.rotation + ')' : ''));
      if (!sets.some(s => s[1])) return none('The drop tables Pantheon holds list nothing for ' + who.name + '.');
      note(S, 'enemy', hits.length ? hits : ['Not listed.'], 'the drop tables Pantheon holds');
      return say(hits.length ? 'Yes: ' + hits.slice(0, 4).join('; ') + '.' : 'No, the drop tables Pantheon holds list no ' + r.name + ' for ' + who.name + '.', { asks: hits.length ? [] : ['Where do I get ' + r.name + '?'] });
    }

    // ---------- Where things are, and what an enemy is ----------
    const levels = n => (n.low && n.high ? 'level ' + n.low + ' to ' + n.high : '');
    const nodeLine = n => n.name + ' is on ' + (n.planet === 'Void' ? 'the ' : '') + n.planet + ([n.mission, n.faction, levels(n)].filter(Boolean).length ? ': ' + [n.mission, n.faction, levels(n)].filter(Boolean).join(', ') : '') + '.';
    function whereIs(S, p) {
      if (p.node) { S.name = p.node.name; note(S, 'node', [nodeLine(p.node)], 'DE\'s game data'); return say(nodeLine(p.node), { asks: ['What does ' + p.node.name + ' give?'] }); }
      const f = p.foe, h = homes(S, f); S.name = f.name;
      if (h.length) { note(S, 'enemy', h.map(nodeLine), 'WARFRAME Wiki, DE\'s game data'); return say(f.name + ' is at ' + andList(h.map(n => n.name + ' (' + n.planet + ')')) + '.', { asks: ['What does ' + f.name + ' drop?'] }); }
      const at = nodeNames(f), on = f.planets || [];
      if (!at.length && !on.length) return none('Pantheon has no data on where ' + f.name + ' is found.');
      note(S, 'enemy', on.concat(at), 'WARFRAME Wiki');
      return say(f.name + ' is found ' + (on.length ? 'on ' + andList(on.slice(0, 6)) : '') + (at.length ? (on.length ? ', in ' : 'in ') + andList(at.slice(0, 4)) : '') + '.');
    }
    function foe(S, p) {
      if (p.node) return whereIs(S, p);
      const f = p.foe; S.name = f.name;
      const nums = [f.health ? n0(f.health) + ' health' : '', f.shield ? n0(f.shield) + ' shields' : '', f.armor ? n0(f.armor) + ' armor' : ''].filter(Boolean);
      note(S, 'enemy', [f.faction, f.type].concat(nums).filter(Boolean), 'WARFRAME Wiki, Enemies');
      if (p.more === 'faction') return f.faction ? say((p.asked ? (key(f.faction).includes(p.asked) || p.asked.includes(key(f.faction)) ? 'Yes. ' : 'No. ') : '') + f.name + '\'s faction is ' + f.faction + '.') : none('Pantheon has no faction for ' + f.name + '.');
      if (p.more === 'numbers') return nums.length ? say(f.name + ' has ' + andList(nums) + ' at its base level, by the wiki\'s numbers; it has more at higher levels.') : none('Pantheon has no health numbers for ' + f.name + '.');
      const h = homes(S, f), boss = /boss/i.test(f.type || '');
      return f.faction || h.length ? say((p.yes ? (boss === (p.yes === 'boss') || p.yes === 'enemy' ? 'Yes. ' : 'No. ') : '') + f.name + ' is ' + (boss ? 'a boss' : 'an enemy') + (f.faction && key(f.faction) !== key(f.name) ? ' (' + f.faction + ')' : '') + (h.length ? ', fought at ' + andList(h.map(n => n.name + ' (' + n.planet + ')')) : '') + '.' + (nums.length ? ' At its base level it has ' + andList(nums) + '.' : ''),
        { asks: ['What does ' + f.name + ' drop?', 'What is ' + f.name + ' weak to?'] }) : null;
    }
    function bossOf(S, p) {
      const list = call(S, 'foes', []).filter(f => isBoss(f)).map(f => [f, homes(S, f).filter(n => (!p.planet || key(n.planet) === key(p.planet)) && /assassination/i.test(n.mission || ''))]).filter(x => x[1].length);
      if (!list.length) return none('Pantheon has no boss listed for ' + p.planet + '.');
      const by = new Map(); for (const [f, h] of list) for (const n of h) { const at = n.name + (p.planet ? '' : ' (' + n.planet + ')'); if (!by.has(at)) by.set(at, []); by.get(at).push(f.name); }
      S.name = list[0][0].name;
      const lines = [...by].map(([n, names]) => andList(names) + ' at ' + n);
      note(S, 'bosses', lines, 'WARFRAME Wiki, DE\'s game data');
      if (!p.planet) return say('The bosses of the star chart: ' + lines.join('; ') + '.');
      return say('On ' + p.planet + ': ' + lines.join('; ') + '.');
    }
    function fight(S, p) {
      // (Orbs, Eidolons and the like have shields that take one damage type at a time: a faction's weakness would mislead.)
      const w = p.foe.faction && !/\borb\b|lyst$|\barchon\b/i.test(p.foe.name) ? weak(S, { slot: key(p.foe.name) }) : null; S.name = p.foe.name;
      return w && w.known !== false ? say('I can\'t tell how to play the fight, but I know this: ' + w.text) : none('I can\'t tell how to play that fight.');
    }
    const MISSIONS = 'survival|defense|capture|exterminate|spy|sabotage|rescue|disruption|excavation|interception|mobile defense|assassination|assault|hijack|defection';
    function nodeList(S, p) {
      const list = call(S, 'nodes', []).filter(n => key(n.mission) === p.mission && (!p.planet || key(n.planet) === key(p.planet)));
      if (!list.length) return none('The star chart has no ' + p.mission + ' mission' + (p.planet ? ' on ' + p.planet : '') + ' that Pantheon knows of.');
      const lines = list.sort((a, b) => (a.low || 0) - (b.low || 0)).map(n => n.name + (p.planet ? '' : ' (' + n.planet + ')') + (levels(n) ? ', ' + levels(n) : ''));
      note(S, 'nodes', lines, 'DE\'s game data');
      return say(n0(list.length) + ' ' + p.mission + ' ' + word(list.length, 'mission', 'missions') + (p.planet ? ' on ' + p.planet : '') + ': ' + lines.slice(0, 8).join('; ') + '.' + (lines.length > 8 ? ' The lowest levels are first.' : ''));
    }
    function resourcesOn(S, p) {
      const all = call(S, 'planetResources', {});
      if (p.planet) { const hit = Object.keys(all).find(x => key(x) === key(p.planet)); if (!hit) return none('Pantheon has no list of resources for ' + p.planet + '.'); note(S, 'resources', all[hit], 'WARFRAME Wiki'); return say('On ' + hit + ' you find ' + andList(all[hit]) + '.'); }
      const r = thing(S, p.item); if (r.answer) return r.answer;
      const on = Object.keys(all).filter(x => all[x].some(i => key(i) === key(r.name)));
      if (!on.length) return null;
      note(S, 'resources', on, 'WARFRAME Wiki');
      return say(r.note + r.name + ' is a resource of ' + andList(on) + '.', { asks: ['Where do I get ' + r.name + '?'] });
    }

    // ---------- Trading ----------
    // Whole kinds of thing, as the same rule judges them.
    // (Rivens can be traded in the game; the rule says no to them only because the trade lists leave them out.)
    const GROUPS = [[/^(?:.+ )?rivens?(?: mods?)?$/, 'Yes, Rivens can be traded.'], [/^(?:void )?relics?$/, 'Yes, Void Relics can be traded.'], [/^prime (?:parts?|sets?|blueprints?|items?)$/, 'Yes, Prime parts and blueprints can be traded. A built Prime Warframe or weapon can\'t.'], [/^umbral? mods?$/, 'No, Umbral mods can\'t be traded.'],
      [/^prisma(?: weapons?)?$/, 'Yes, Prisma weapons can be traded.'],
      [/^(?:wraith|vandal)(?: weapons?)?$/, 'Wraith and Vandal weapons that you get finished, such as from Baro Ki\'Teer, can be traded. Those you build from parts can\'t; their blueprints and parts can.'], [/^mods?$/, 'Most mods can be traded. Flawed, Umbral and a few Primed ones can\'t; ask about one by name.'], [/^arcanes?$/, 'Yes, arcanes can be traded. Legendary ones need Mastery Rank 11.'],
      [/^(?:resources?|materials?)$/, 'Most resources can\'t be traded. A few can, such as Necramech parts and faceted gems; ask about one by name.'], [/^(?:warframes?|frames?)$/, 'No, a built Warframe can\'t be traded. The parts and blueprints of a Prime one can.']];
    function trade(S, p) {
      const s = String(p.slot).replace(/\s+(to|with|for) (other |my |a )?(players?|friends?|people|platinum|plat|someone)\b.*$/, '');
      if (/^(platinum|credits?)$/.test(s)) return none('Pantheon\'s trading table doesn\'t cover that.');
      const all = GROUPS.find(g => g[0].test(s.replace(ARTICLE, '')));
      if (all) { S.name = s; note(S, 'trading', [all[1]], 'WARFRAME Wiki, Trading'); return say(all[1] + (/^No/.test(all[1]) ? '' : ' Trading needs Mastery Rank 2.')); }
      const relic = s.match(/^((?:lith|meso|neo|axi|requiem) [a-z0-9]+)(?: relics?)?$/), r = relic ? { name: relic[1].replace(/\b[a-z]/g, c => c.toUpperCase()) + ' Relic', note: '' } : thing(S, s, n => 'Can I trade ' + n + '?');
      if (r.answer) return r.answer;
      S.name = r.name;
      const src = () => note(S, 'trading', [r.name], 'WARFRAME Wiki (what can be traded), DE\'s ids');
      const built = r.item && /^(Warframe|Weapon|Companion|Archwing|Necramech)$/.test(r.item.kind), more = ' Trading needs Mastery Rank 2' + (r.item && r.item.kind === 'Arcane' ? ', and 11 for a Legendary arcane' : '') + '.';
      let t = null;
      try { t = S.ctx.tradable ? S.ctx.tradable(r.name) : null; } catch (e) { t = null; }
      // (A few Prime weapons come finished and can be traded as they are: the rule knows them.)
      if (!t && built && / Prime$/.test(r.name)) { src(); return say(r.note + 'Not once it is built. ' + r.name + ' is traded as its parts and blueprints.'); }
      if (t == null) return none(r.note + 'Pantheon can\'t tell whether ' + r.name + ' can be traded.');
      src();
      return say(r.note + (t ? 'Yes, ' + r.name + ' can be traded.' + more : 'No, ' + r.name + ' can\'t be traded.'));
    }

    // ---------- Quests, Junctions and what opens a place ----------
    const items = S => { const u = call(S, 'unlocks', null); return u ? u.items : []; };
    const short = it => (it.kind === 'junction' ? it.id.slice(9) + ' Junction' : it.name);
    function questOf(S, slot) {
      const s = slotOf(S, slot); if (!s) return null;
      return find(items(S).filter(i => i.kind === 'quest'), String(s).replace(/ quests?$/, ''));
    }
    // A place or system by the words players use for it.
    const GATES = [[/\bhelminth\b/, 'The Helminth'], [/\bsorties?\b/, 'Sorties'], [/\brailjack\b/, 'Railjack'], [/\bzariman\b/, 'The Zariman Ten Zero'], [/\bcircuit\b/, 'The Circuit'], [/\bsteel path\b/, 'The Steel Path'], [/\barchon hunts?\b/, 'Archon Hunts'], [/\barbitrations?\b/, 'Arbitrations'],
      [/\bdeep archimedea\b|\beda\b/, 'Deep Archimedea'], [/\btemporal archimedea\b|\beta\b/, 'Temporal Archimedea'], [/\bnetracells?\b/, 'Netracells'], [/\b(lich|liches|kuva lich|kuva liches)\b/, 'Kuva Liches'], [/\bsisters?( of parvos)?\b/, 'Sisters of Parvos'], [/\b(sanctuary )?onslaught\b/, 'Sanctuary Onslaught'],
      [/\b(cetus|plains of eidolon|plains|eidolons?)\b/, 'Cetus and the Plains of Eidolon'], [/\b(fortuna|orb vallis|vallis)\b/, 'Fortuna and the Orb Vallis'], [/\b(necralisk|cambion drift)\b/, 'The Necralisk and the Cambion Drift'], [/\bnecramechs?\b/, 'Your own Necramech'], [/\barchwings?\b/, 'Archwing'], [/\bfocus\b/, 'Focus (first ways)'],
      [/\blua\b/, 'Lua'], [/\bkuva fortress\b/, 'The Kuva Fortress'], [/\brivens?( mods?)?\b/, 'Riven mods'], [/\bincarnons?( genesis)?( adapters?)?\b/, 'Incarnon Genesis adapters'], [/\bnightwave\b/, 'Nightwave'], [/\btrad(e|ing)\b/, 'Trading with players'], [/\bsyndicates?\b/, 'The six faction syndicates'], [/\b(hollvania|1999)\b/, 'H\u00f6llvania (1999)'], [/\b(sanctum( anatomica)?|cavia)\b/, 'Cavia (Sanctum Anatomica)'], [/\bisleweaver\b/, 'Isleweaver'], [/\bfornax\b/, 'Fornax (Tau System)'], [/\bperita\b/, 'Perita (Tau System)']];
    function gateOf(S, slot) {
      const s = bare(slot).replace(/ (missions?|access|unlocked|open)$/, ''), hit = GATES.find(g => { const m = s.match(g[0]); return m && m[0] === s; });
      return hit ? items(S).find(i => i.kind === 'gate' && i.name === hit[1]) || null : items(S).find(i => i.kind === 'gate' && bare(i.name.replace(/ \(.*$/, '')) === s) || null;
    }
    const junctionOf = (S, slot) => { const s = bare(slot).replace(/ junction( tasks?)?$/, ''); return items(S).find(i => i.kind === 'junction' && key(i.id.slice(9)) === s) || null; };
    const known = S => { const u = call(S, 'unlocks', null); return !!(u && u.known && S.ctx.has && S.ctx.has.account); };
    // What the account says of it: done, open, or what is still missing.
    function state(S, it) {
      if (!known(S)) return '';
      const miss = (it.needs || []).filter(n => n.met === false).map(n => (n.quest ? 'the quest ' + n.quest : n.junction ? 'the ' + n.junction + ' Junction' : n.text) + (n.have != null ? ' (you have ' + n.have + ')' : ''));
      return it.state === 'done' ? (it.kind === 'gate' ? ' Your account has what it takes.' : ' You have done it.') : miss.length ? ' You still need ' + andList(miss) + '.' : it.state === 'open' ? ' You can do it now.' : '';
    }
    function unlock(S, p) {
      const it = p.it; S.name = short(it);
      const open = go('kairos', 'path', 'Open Guided path'), src = 'WARFRAME Wiki' + (known(S) ? ', the account copy' : '');
      if (it.kind === 'junction') {
        const tasks = it.needs.filter(n => n.quest).map(n => 'Complete the quest ' + n.quest).concat(it.tasks || []);
        note(S, 'junction', tasks, src);
        return say(it.id.slice(9) + ' opens with its Junction, ' + it.name.replace(/^.*\((on .+)\)$/, '$1') + '.' + (tasks.length ? ' Its tasks: ' + tasks.map(t => t.replace(/\.$/, '')).join('; ') + '.' : '') + state(S, it), { go: open });
      }
      if (it.kind === 'gate') { note(S, 'unlock', [it.how], src); return say(it.name + ': ' + it.how + state(S, it), { go: open }); }
      const needs = it.needs.map(n => (n.quest ? 'the quest ' + n.quest : n.ask != null ? '' : n.junction ? 'the ' + n.junction + ' Junction' : n.text)).filter(Boolean), asks = it.needs.filter(n => n.ask != null && n.met !== true).map(n => n.ask);
      note(S, 'quest', needs.length ? needs : ['Nothing before it.'], src);
      return say((needs.length ? it.name + ' needs ' + andList(needs) + '.' : it.name + ' asks for nothing before it.') + (asks.length ? ' Pantheon can\'t see this for itself: ' + asks.join(' ') : '') + state(S, it), { go: open, asks: ['What does ' + it.name + ' give?'] });
    }
    const opens = (S, s) => { const q = questOf(S, s); return q && key(q.name).replace(/^the /, '') === bare(s) ? q : gateOf(S, s) || junctionOf(S, s) || q; };
    // (The wiki's list has a bare number where it shows the credits picture.)
    const told = list => String(list).replace(/\s+/g, ' ').replace(/(^|, )(\d[\d,]*)(?=$|, [A-Z])/g, '$1$2 credits');
    // A kind of mission that is no item: its name, the quest that opens it and where the star chart has it.
    const typeOf = (S, s) => call(S, 'missionTypes', []).find(n => key(n) === key(s) || bare(n) === bare(s)) || null;
    function missionType(S, p) {
      const name = p.type, all = call(S, 'quests', {}), by = Object.keys(all).filter(q => (all[q].gives || []).concat(all[q].reward || []).some(x => key(x) === 'access to ' + key(name)));
      const on = [...new Set(call(S, 'nodes', []).filter(n => key(n.mission) === key(name) || key(n.name).startsWith(key(name))).map(n => n.planet))];
      S.name = name; note(S, 'mission type', by.concat(on).concat(name), 'DE\'s game data, WARFRAME Wiki');
      return say(name + ' is a kind of mission.' + (by.length ? ' The quest ' + andList(by) + ' opens it.' : '') + (on.length ? ' The star chart has it on ' + andList(on.slice(0, 6)) + '.' : '') + ' Pantheon has no description of how it is played.');
    }
    function questAbout(S, p) {
      const needs = p.it.needs.filter(n => n.quest).map(n => n.quest);
      S.name = p.it.name; note(S, 'quest', needs.concat(p.it.gives ? [p.it.gives] : []), 'WARFRAME Wiki');
      return say(p.it.name + ' is a quest.' + (needs.length ? ' It comes after ' + andList(needs) + '.' : '') + (p.it.gives ? ' It gives: ' + told(p.it.gives) + '.' : '') + state(S, p.it), { go: go('lugh', 'quests', 'Open Quests'), asks: ['How do I start ' + p.it.name + '?'] });
    }
    function questGives(S, p) {
      S.name = p.it.name;
      const list = p.it.gives; if (!list) return none('Pantheon has no list of what ' + p.it.name + ' gives.');
      note(S, 'quest', [list], 'WARFRAME Wiki');
      return say(p.it.name + ' gives: ' + told(list) + '.');
    }
    function questAfter(S, p) {
      S.name = p.it.name;
      const all = call(S, 'quests', {}), next = Object.keys(all).filter(n => (all[n].quests || []).includes(p.it.name) || all[n].previous === p.it.name);
      if (!next.length) return none('Pantheon knows of no quest that follows ' + p.it.name + '.');
      note(S, 'quest', next, 'WARFRAME Wiki');
      return say('After ' + p.it.name + ' ' + word(next.length, 'comes ', 'come ') + andList(next) + '.');
    }
    function questDone(S, p) {
      S.name = p.it.name;
      if (!known(S)) return none('No account is loaded, so I can\'t see which quests you have done.', { go: go('muninn', 'overview', 'Open Inventory') });
      note(S, 'quest', [p.it.state], 'the account copy');
      return p.it.state === 'done' ? say('Yes, you have done ' + p.it.name + '.') : p.it.needs.length || p.it.key ? say('No, your account doesn\'t show ' + p.it.name + ' as done.' + state(S, p.it), { go: go('lugh', 'quests', 'Open Quests') }) : none('Pantheon can\'t tell whether you have done ' + p.it.name + '.');
    }
    function questsLeft(S, p) {
      if (!known(S)) return none('No account is loaded, so I can\'t see which quests you have done.', { go: go('muninn', 'overview', 'Open Inventory') });
      const all = items(S).filter(i => i.kind === 'quest'), done = all.filter(i => i.state === 'done'), left = all.filter(i => i.state !== 'done'), can = left.filter(i => i.state === 'open'), open = { go: go('lugh', 'quests', 'Open Quests') };
      note(S, 'quests', left.map(i => i.name + ': ' + i.state), 'WARFRAME Wiki, the account copy');
      if (p.more === 'count') return say('You have done ' + n0(done.length) + ' of the ' + n0(all.length) + ' quests Pantheon knows.', open);
      if (!left.length) return say('You have done every quest Pantheon knows.', open);
      return say((p.more === 'next' ? '' : 'You have ' + n0(left.length) + ' ' + word(left.length, 'quest', 'quests') + ' left: ' + some(left.map(i => i.name), 12) + '. ') + (can.length ? 'You can start ' + andList(can.slice(0, 5).map(i => i.name)) + ' now.' : ''), open);
    }
    function questFor(S, p) {
      const r = thing(S, p.slot); if (r.answer) return r.answer;
      const all = call(S, 'quests', {}), want = key(r.name), hit = Object.keys(all).filter(n => (all[n].gives || []).concat(all[n].reward || []).some(x => key(x) === want || key(x) === want + ' blueprint'));
      if (!hit.length) return none(r.note + 'Pantheon knows of no quest that gives ' + r.name + '.', { asks: ['Where do I get ' + r.name + '?'] });
      note(S, 'quest', hit, 'WARFRAME Wiki');
      return say(r.note + r.name + ' comes from the quest ' + andList(hit) + '.', { asks: ['How do I start ' + hit[0] + '?'] });
    }

    // ---------- The kinds: each fits only when its name is one the tables hold ----------
    const G = (S, s) => (s ? giver(S, s) : null), Q = (S, s) => { const it = s ? questOf(S, s) : null; return it ? { it } : null; };
    const at = (S, s, more) => { const g = G(S, s); return g ? Object.assign(g, more || {}) : null; };
    const foeP = (S, s, more) => { const f = s ? foeOf(S, s) : null; return f ? Object.assign({ foe: f }, more || {}) : null; };
    const first = m => m.slice(1).find(Boolean);
    // The same question again about another name ("and Ruk?"), or null when that name does not fit it.
    const again = (S, id, p, s) => {
      if (/^(drops of|place of)$/.test(id)) return giver(S, s);
      if (/^(foe|foe numbers|foe faction|foe is boss|fight)$/.test(id)) return foeP(S, s, p.more ? { more: p.more } : {});
      if (/^quest (after|done|gives)$|^quest$/.test(id)) return Q(S, s);
      if (/^(unlock|planet)$/.test(id)) { const it = opens(S, s); return it ? { it } : null; }
      if (/^(resources on|boss of|nodes)$/.test(id) && p.planet) { const pl = planetIn(S, s); return pl ? Object.assign({}, p, { planet: pl }) : null; }
      if (id === 'weak') { const f = foeOf(S, s); return f && f.faction ? { slot: key(f.name) } : null; }
      return null;
    };
    const list = [
      ['how to trade', /^(?:how|where|when) (?:do|can|does|to)(?: (?:i|you|we|one))? trad(?:e|ing)(?: work| with .+)?$|^can i trade(?: yet| now| with .+)?$|^(?:trade|trading) requirements?$|^what (?:mastery rank|mr|rank) (?:do i need|is needed|do you need) (?:to|for) trad(?:e|ing)$/, (m, S) => { const it = gateOf(S, 'trading'); return it ? { it } : null; }, unlock],
      ['trade tax', /\btrad(?:e|ing) tax\b/, () => ({}), () => none('Pantheon has no list of the trade tax.')],
      ['trade', /^(?:can|could|may) (?:i|you|we) (?:trade|sell|give away|gift) (?:the |an? |my )?(.+)$|^(?:is|are) (?:the |an? |my )?(.+?) (?:un)?trad(?:e)?able(?: .*)?$|^can (?:the |an? )?(.+?) be (?:traded|sold)(?: .*)?$|^(.+?) (?:un)?trad(?:e)?able$|^trade (?:the |an? |my )?(.+)$|^can i (?:give|gift|send) (?:my |a )?(?:friend|clan ?mate|player) (?:the |an? |my )?(.+)$/, m => ({ slot: first(m) }), trade],
      ['quest gives item', /^(?:what|which) quests? (?:gives?|rewards?|unlocks?|is for|has) (?:me |you )?(?:the |an? )?(.+)$|^quests? for (?:the |an? )?(.+)$/, (m, S) => { const s = first(m); return resolve(S, s).none ? null : { slot: s }; }, questFor],
      ['quest after', /^(?:what|which)(?: quest)? (?:comes?|is|do i do|follows?)(?: next)? ?(?:after)? (?:the quest )?(.+)$/, (m, S, q) => (/\bafter\b|\bfollow/.test(q) ? Q(S, m[1].replace(/^after /, '')) : null), questAfter],
      ['quests for', /^(?:what|which) quests? (?:do i need|are needed|must i do|do i have to do)(?: to do)? (?:for|to (?:unlock|start|open|get|access|do)) (?:the )?(.+)$/, (m, S) => { const it = opens(S, m[1]); return it ? { it } : null; }, unlock],
      ['quests count', /^how many quests\b/, () => ({ more: 'count' }), questsLeft],
      ['quests left', /^(?:what|which|list|show)\b.*\bquests? (?:do i (?:still )?(?:have|need)|am i|are (?:left|open|there|available)|have i|left|i have|i am|not)\b.*$|^(?:my |remaining |unfinished )?quests(?: left)?$/, () => ({ more: 'left' }), questsLeft],
      ['quest next', /^(?:what (?:is )?)?(?:my |the )?next quest\b.*$|^(?:what|which) quests? (?:should|can|do|could) i (?:do|start|play)\b(?!.*\b(?:for|before|after)\b).*$/, () => ({ more: 'next' }), questsLeft],
      ['quest done', /^(?:have|did|has) i (?:already )?(?:done|do|finish|finished|complete|completed|beat|beaten|played|play) (.+?)(?: yet| already)?$|^(?:is|are) (.+?) (?:done|finished|completed)$/, (m, S) => Q(S, first(m)), questDone],
      ['quest gives', /^what (?:do|does|will|can) (?:i|you|we) get (?:from|for|by|after) (?:doing |finishing |completing )?(.+)$|^what (?:does|do) (.+?) (?:give|unlock|reward|open)s?(?: me| you)?$|^(?:the )?rewards? (?:for|of|from) (.+)$|^(.+?) (?:quest )?rewards?$/, (m, S) => Q(S, first(m)), questGives],
      ['quest needs', /^do i (?:need|have) (?:to (?:do|finish|complete) )?(.+?) (?:for|to (?:start|do|play|unlock)|before) (.+)$/, (m, S) => (questOf(S, m[1]) ? Q(S, m[2]) : null), unlock],
      ['unlock', /^(?:how|where|when|what) (?:do|can|could|to|does)(?: (?:i|you|we|one))? (?:start|unlock|begin|access|open|get to|get into|do|reach|enter|play|get)(?: up)? (?:the |access to )*(.+?)(?: quest)?$|^why (?:can not i|can i not|cannot i|cant i|can t i|can i) (?:start|unlock|do|play|access|open|enter|get into|get to) (?:the )?(.+)$|^(?:requirements?|prerequisites?) (?:for|of) (.+)$|^(?:what (?:is|are) )?(?:the )?tasks? (?:for|of|on) (?:the )?(.+? junction)$|^(?:what|which)? ?quests? before (.+)$|^what (?:unlocks|opens) (.+)$|^(.+?) (?:quest )?(?:requirements?|prerequisites?|unlock)$|^what (?:do|does) (?:i|you) (?:need|have)(?: to do)? (?:for|to (?:start|unlock|do|open|access|get to|begin|play)) (.+)$|^mastery rank (?:needed|required|requirement) (?:for|of) (.+)$|^(.+? junction)(?: tasks?)?$/, (m, S, q) => {
        const s = first(m);
        // "How do I get a Kubrow" asks for the thing, not for the quest with that word in its name.
        const it = opens(S, s.replace(/^junction to (.+)$/, '$1 junction')), whole = it && (it.kind === 'gate' || key(short(it)).replace(/^the /, '') === bare(s));
        const get = /^(?:how|where) (?:do|can|to)(?: i| you| we)? get /.test(q);
        if (isItem(S, s) && !(whole && !get)) return null;
        return it && (it.kind !== 'quest' || whole || !get || /\bquest\b/.test(q)) ? { it } : null;
      }, unlock],
      ['resources on', /^(?:what |which )?(?:resources?|materials?) (?:are |can i (?:get|find|farm) |do(?:es)? |is |drops? )?(?:on|in|from|at) (.+?)(?: have)?$|^(.+?) resources?$|^what resources? (?:does|do) (.+?) have$/, (m, S) => { const pl = planetIn(S, first(m)); return pl ? { planet: pl } : null; }, resourcesOn],
      ['planets with', /^(?:what|which) planets? (?:have|has|give|gives|drops?|contain|contains) (?:the |an? )?(.+)$/, (m, S) => { const r = resolve(S, m[1]); return r.item && Object.values(call(S, 'planetResources', {})).some(l => l.some(i => key(i) === key(r.name))) ? { item: m[1] } : null; }, resourcesOn],
      ['bosses', /^(?:(?:what|which|who|list|show)\b.*?)?\b(?:all |of |the )*bosses(?: are there| in the game)?$/, () => ({ planet: '' }), bossOf],
      ['boss of', /\bboss(?:es)?\b.*\b(?:of|on|in|at|for)\b (.+)$|^(.+?) boss(?:es)?$/, (m, S) => { const pl = planetIn(S, first(m)); return pl ? { planet: pl } : null; }, bossOf],
      ['nodes', new RegExp('\\b(' + MISSIONS + ')(?: missions?| nodes?)?\\b'), (m, S, q) => { const pl = planetIn(S, q); return /\b(missions?|nodes?|where|which|what|list|any)\b/.test(q) && pl && !/\b(fissures?|sortie|drop|drops|relics?)\b/.test(q) ? { mission: m[1], planet: pl } : null; }, nodeList],
      ['foe gives item', /^(?:does|do|can) (?:the |an? )?(.+?) (?:drop|give|reward|have)s? (?!from\b|in\b|on\b)(?:the |an? )?(.+)$/, (m, S) => (G(S, m[1]) && !resolve(S, m[2]).none ? { from: m[1], item: m[2] } : null), givesThat],
      ['item from foe', /\b(?:drop )?(?:chance|rate|odds) (?:of|for) (?:the |an? )?(.+?) (?:from|on|at|in) (?:the |an? )?(.+)$/, (m, S) => (G(S, m[2]) && !resolve(S, m[1]).none ? { from: m[2], item: m[1] } : null), givesThat],
      ['drops of', new RegExp('^(?:what|which)(?: \\w+)? (?:does|do|can|will) (?:the |an? )?(.+?) (?:drop|give|have|reward)s?(?: .*)?$|^(?:what|which)(?: \\w+)? (?:drops?|comes?|is dropped|can drop) (?:from|at|on|in|by) (?:the )?(.+)$|^(?:what|which)(?: \\w+)? (?:do|can|will|could) (?:i|you|we) (?:get|farm|earn|loot) (?:from|at|on|in|by|for)(?: killing| beating| fighting| doing| running)? (?:the )?(.+)$'
        + '|^(?:the )?(?:loot|drops?|rewards?|drop (?:table|list)) (?:from|of|for|on|at|in) (?:the )?(.+)$|^(?:the )?(.+?)s? (?:drops?|loot|rewards?|drop (?:table|list)|loot table)$|^do (?:the )?(.+?) drop anything(?: .*)?$|^(?:farm(?:ing)? )(.+)$|^(.+?) farm(?:ing)?$'), (m, S, q) => { const g = G(S, first(m)); return g && (/\b(drops?|loot|rewards?|farm)\b/.test(q) || rowsOf(S, (g.foe || g.node).name) || (g.foe && homes(S, g.foe).length)) ? Object.assign(g, { only: (q.match(/^(?:what|which) (arcane|relic|mod|blueprint|resource)s? /) || [])[1] || '' }) : null; }, gives],
      ['planet', /^(?:where (?:is|do i find)|how do i find) (.+)$/, (m, S) => { const it = junctionOf(S, m[1]); return it ? { it } : null; }, unlock],
      ['place of', /^where (?:is|are|does|do|can)(?: (?:i|you|we)\b)?(?: (?:find|fight|kill|farm|meet|get to|get)\b)? ?(?:the )?(.+?)(?: spawn| appear| live| found| at| show up| come from)?$|^what is (?:at|on) (?!in\b|now\b)(.+)$|^what (?:type|kind) of (?:mission|node) is (.+)$|^(?:what|which) (?:planet|node|place|mission) (?:is|has) (?:the )?(.+?)(?: on| at| in)?$|^what (?:mission|level|mode|mission type|enemy level|planet)s? (?:is|are|does) (?:the )?(.+?)(?: on| have)?$|^how (?:do|can) (?:i|you|we) (?:find|get to) (?:the )?(.+)$|^(?:what (?:is|are) )?(?:the )?(?:enemy )?levels? (?:of|on|at|for) (?:the )?(.+)$/, (m, S) => {
        const s = first(m); return !s || (IT.test(s.trim()) && !S.it) ? null : at(S, s);
      }, whereIs],
      ['foe numbers', /^(?:health|hp|armou?r|shields?) of (?:the |an? )?(.+)$|^how (?:much|many) (?:health|hp|shields?|armou?r) (?:does|do|has) (?:the |an? )?(.+?)(?: have| got)?$|^(?:the )?(.+?)s? (?:health|hp|armou?r|shields?)$|^how tanky is (?:the )?(.+)$/, (m, S) => foeP(S, first(m), { more: 'numbers' }), foe],
      ['foe faction', /^(?:what|which) faction (?:is|are) (?:the |an? )?(.+)$|^(?:the )?(.+?) faction$/, (m, S) => foeP(S, first(m), { more: 'faction' }), foe],
      ['foe of faction', /^(?:is|are) (?:the |an? )?(.+?) (?:an? )?(grineer|corpus|infested|sentient|orokin|corrupted|narmer)(?: enemy| boss)?$/, (m, S) => foeP(S, m[1], { more: 'faction', asked: m[2] }), foe],
      ['node of faction', /^is (.+?) (?:an? )?(grineer|corpus|infested|corrupted|orokin)(?: mission| node)?$/, (m, S) => { const n = nodeOf(S, m[1]); return n ? { node: n } : null; }, whereIs],
      ['foe is boss', /^is (?:the )?(.+?) an? (boss|enemy)$/, (m, S) => foeP(S, m[1], { more: 'about', yes: m[2] }), foe],
      ['fight', /^how (?:do|can|should|would|to)(?: (?:i|you|we))? (?:beat|kill|fight|defeat|solo|cheese|take down) (?:the |an? )?(.+)$/, (m, S) => foeP(S, m[1]), fight],
      ['mission type', /^what (?:is|are) (.+?)(?: missions?)?$/, (m, S) => {
        // (The item list has things named after missions, as "Survival"; the mission is what is meant. The Circuit has its own answer; Railjack is the ship.)
        const r = resolve(S, m[1]), t = wordOf(m[1]) || (isItem(S, m[1]) && r.item.kind !== 'Resource') ? null : typeOf(S, m[1]);
        return t && !/^(The Circuit|Railjack|Junction)$/.test(t) ? { type: t } : null;
      }, missionType],
      ['quest', /^what (?:is|are) (.+?)(?: about| quest)?$/, (m, S) => { const r = resolve(S, m[1]), it = r.item && !r.note ? null : questOf(S, m[1]); return it && key(it.name).replace(/^the /, '') === bare(m[1]) ? { it } : null; }, questAbout],
      ['foe', /^(?:what|who) (?:is|are) (?:the |an? )?(.+)$|^(?:tell me about|about|info on|explain) (?:the |an? )?(.+)$/, (m, S) => { const s = first(m), r = resolve(S, s); if ((r.item && !r.note) || /^on /.test(s)) return null; if (wordOf(s)) return null; const f = foeP(S, s, { more: 'about' }); const n = !f && !r.item ? nodeOf(S, s) : null; return n ? { node: n } : f && f.foe.faction ? f : null; }, foe]
    ];
    return { list, again, foe: foeOf };
  }

  const api = { kinds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonMetisPlaces = api;
})(typeof window !== 'undefined' ? window : globalThis);
