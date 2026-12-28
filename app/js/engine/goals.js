// Pantheon engine: goals and what they cost (Ganesha with Seshat's requirement trees). Pure functions, no file
// or network access.
// A goal is "have N of this item". For each goal this works out everything it takes from the game's own recipes
// (ExportRecipes: the blueprint, the ingredients, the credits and the build time, down through every component),
// takes what the account already holds, and says what is still missing.
// Goals are worked through in their order, and each takes what it uses out of one shared stock, so a resource is
// never counted for two goals: the first goal in the list is served first.
'use strict';

(function (global) {
  const MAX_DEPTH = 8;
  // (Index plan step 4b) The one plain id: PantheonCodex.idOf (engine/codex.js).
  const plainId = id => PantheonCodex.idOf(id);

  // recipes: the game's ExportRecipes list. Returns { byResult: Map(item -> [recipe...]), byId: Map(blueprint -> recipe) }.
  function recipeIndex(recipes) {
    const byResult = new Map(), byId = new Map();
    for (const r of recipes || []) {
      if (!r || !r.uniqueName || !r.resultType) continue;
      byId.set(r.uniqueName, r);
      const key = plainId(r.resultType);
      if (!byResult.has(key)) byResult.set(key, []);
      byResult.get(key).push(r);
    }
    return { byResult, byId };
  }

  // What the account holds, as one stock: { counts: Map(item id -> count), credits, kept: the blueprints that builds do
  // not use up and that are owned or paid for by a goal already }.
  // account: PantheonAccount.buildAccount's result (resources, blueprints, arsenal), or null for "nothing owned".
  //   index (optional): the recipe index, to turn what the Foundry is building into the things it will make.
  function stockOf(account, index) {
    const counts = new Map(), building = new Map();
    const put = (id, n) => { if (id) counts.set(plainId(id), (counts.get(plainId(id)) || 0) + (Number(n) || 0)); };
    if (account) {
      for (const r of account.resources || []) put(r.type, r.count);
      for (const b of account.blueprints || []) put(b.type, b.count);
      // (Owned gear counts as one each: a goal for something you already own is done.)
      for (const it of account.arsenal || []) put(it && it.type, 1);
      // (Mods and arcanes: every copy, whatever its rank.)
      for (const m of account.mods || []) put(m && m.type, m && m.copies);
      // ("Any item can be a goal", 2026-12-18) Ciphers, restoratives and other gear items, as the Foundry counts them.
      for (const c of account.consumables || []) put(c && c.type, c && c.count);
      for (const b of (account.progress && account.progress.building) || []) {
        const recipe = index && index.byId.get(b.type);
        if (recipe) { const key = plainId(recipe.resultType); building.set(key, (building.get(key) || 0) + Math.max(1, Number(recipe.num) || 1)); }
      }
    }
    return { counts, building, kept: new Set(), credits: account && account.summary ? Number(account.summary.credits) || 0 : 0 };
  }

  // One item of a goal's tree. Takes from the stock what is there, and for the rest follows the item's recipe
  // (the blueprint itself, then each ingredient). ctx collects the goal's totals.
  //   node: { id, need, have, missing, blueprint (this line is a blueprint), recipe: { id, crafts, credits, seconds,
  //           rushPlat, makes } or null, children: [node], seconds (this build after its longest ingredient chain),
  //           ready (nothing under it is missing: it can be built now, credits aside),
  //           market: { each, credits, text } when nothing makes it but the Market sells it built (ctx.bought),
  //           price: { each, credits } for a missing blueprint that has to be bought for credits (ctx.blueprintPrice) }
  // kept: a blueprint that a build does not use up: one is enough for every goal, so it is paid for once.
  function expand(id, need, index, stock, ctx, depth, path, isBlueprint, kept) {
    id = plainId(id);
    const held = stock.counts.get(id) || 0;
    const have = Math.min(held, need);
    if (have) stock.counts.set(id, held - have);
    if (have && kept) stock.kept.add(id);
    let rest = need - have;
    // What the Foundry is already building counts as on its way: not held yet, not missing either.
    const coming = stock.building ? Math.min(stock.building.get(id) || 0, rest) : 0;
    if (coming) { stock.building.set(id, stock.building.get(id) - coming); rest -= coming; ctx.building += coming; }
    const node = { id, need, have, building: coming, missing: rest, blueprint: !!isBlueprint, recipe: null, children: [], seconds: 0, ready: rest === 0 };
    if (rest <= 0) return node;
    const recipes = isBlueprint ? null : index.byResult.get(id);
    // A plain resource that drops in missions is gathered, not built, even where the game has a recipe for it
    // (Neural Sensors can be built from 100,000 Alloy Plate; nobody should be told to). The goal itself is always built.
    const gathered = !!(recipes && depth > 0 && ctx.gathered && ctx.gathered(id));
    if (gathered) node.alsoBuildable = true;
    const recipe = recipes && !gathered && depth < MAX_DEPTH && !path.includes(id) ? recipes[0] : null;
    // ("Read the wiki lines too", 2026-12-18) Nothing makes it, but the Market sells it built for credits (the Lex, the
    // MK1 weapons): a purchase. Its credits count like a build's, it takes no time, and it is ready to buy now.
    const bought = !recipe && !isBlueprint && ctx.bought ? ctx.bought(id) : null;
    if (bought && bought.each > 0) {
      node.market = { each: bought.each, credits: bought.each * rest, text: bought.text || '' };
      ctx.credits += node.market.credits;
      // (BH3-004) Ready to buy when it is the goal itself; inside a recipe it is still to buy, not in hand, so the build
      // above it waits for it (an Aklex is "buy 2 Lex, then build", not "ready to build").
      node.ready = depth === 0;
      return node;
    }
    // ("Any item can be a goal", 2026-12-18) Nothing makes it, but it comes with other gear (Artax with Taxon, Vulklok with
    // Diriga, the Mausolon with any Necramech): the path is getting that, and owning it finishes this. What it comes with
    // is not used up by this goal (the player keeps both).
    const comes = !recipe && !isBlueprint && ctx.comesWith ? ctx.comesWith(id) : null;
    const parents = comes && depth < MAX_DEPTH ? (comes.ids || []).map(plainId).filter(p => p && p !== id && !path.includes(p)) : [];
    if (parents.length) {
      node.via = parents[0];
      node.viaAll = parents;
      const owned = Math.min(rest, parents.reduce((s, p) => s + (stock.counts.get(p) || 0), 0));
      if (owned) { node.have += owned; rest -= owned; node.missing = rest; }
      if (rest <= 0) { node.ready = true; return node; }
      const child = expand(parents[0], rest, index, stock, ctx, depth + 1, path.concat([id]), false);
      node.children.push(child);
      if (child.missing <= 0) { node.missing = 0; node.building = child.building; }
      node.ready = child.ready && !child.building;
      node.seconds = child.seconds;
      return node;
    }
    if (!recipe) {
      // Nothing makes it: it has to be found, bought or earned.
      ctx.missing.set(id, (ctx.missing.get(id) || 0) + rest);
      if (isBlueprint) {
        ctx.blueprints.add(id);
        const price = ctx.blueprintPrice && !stock.kept.has(id) ? ctx.blueprintPrice(id) : null;
        if (price && price.each > 0) {
          node.price = { each: price.each, credits: price.each * rest };
          ctx.credits += node.price.credits;
          ctx.prices.set(id, (ctx.prices.get(id) || 0) + node.price.credits);
          if (kept) stock.kept.add(id);
        }
      }
      return node;
    }
    const makes = Math.max(1, Number(recipe.num) || 1);
    const crafts = Math.ceil(rest / makes);
    node.recipe = { id: recipe.uniqueName, crafts, makes, credits: (Number(recipe.buildPrice) || 0) * crafts, seconds: Number(recipe.buildTime) || 0,
      rushPlat: (Number(recipe.skipBuildTimePrice) || 0) * crafts, alternatives: recipes.length - 1 };
    ctx.credits += node.recipe.credits;
    ctx.crafts += crafts;
    const next = path.concat([id]);
    // The blueprint: one per build when it is used up, otherwise one for all of them.
    node.children.push(expand(recipe.uniqueName, recipe.consumeOnUse === false ? 1 : crafts, index, stock, ctx, depth + 1, next, true, recipe.consumeOnUse === false));
    for (const ing of recipe.ingredients || []) {
      if (!ing || !ing.ItemType) continue;
      node.children.push(expand(ing.ItemType, (Number(ing.ItemCount) || 0) * crafts, index, stock, ctx, depth + 1, next, false));
    }
    node.ready = node.children.every(c => c.ready && !c.building);
    node.seconds = node.recipe.seconds + Math.max(0, ...node.children.map(c => c.seconds));
    return node;
  }

  // goals: [{ id, item, count }] in order of priority. Returns { goals: [per goal], missing: [{ id, count }] across
  // all goals, credits: { needed, held, short } }.
  //   opts.masteryOf(id): the mastery rank the thing asks for.
  //   per goal: { goal, tree, done (already held), coming (the Foundry is building it), ready (can be built now),
  //   mastery: { needed, have, short }, building (things under it the Foundry is building), credits, creditsShort (after earlier
  //   goals took theirs), seconds (longest chain of builds, one after another down each branch), crafts,
  //   missing: [{ id, count, blueprint, credits (what buying it adds to the goal's credits, 0 for a thing with no price) }] }
  //   credits: every build, everything bought built from the Market and every blueprint that has to be bought
  //   (blueprintCredits: the blueprints' share).
  //   opts.gathered(id): true for a thing that is gathered, not built, when it is an ingredient (see expand).
  //   opts.bought(id): { each, text } for a thing nothing makes that the Market sells built for credits (acquisitionIndex).
  //   opts.blueprintPrice(id): { each } for a blueprint that is only bought, for credits; null when it is got another way.
  //   opts.comesWith(id): { ids, from } for a thing nothing makes that comes with other gear (comesWithIndex): its tree is
  //   then the tree of the first of ids (node.via), and owning any of them finishes it.
  function plan(goals, index, account, opts) {
    const stock = stockOf(account, index);
    const mr = account && account.summary && account.summary.mr != null ? Number(account.summary.mr) : null;
    let creditsLeft = stock.credits;
    const all = new Map();
    const out = [];
    for (const goal of goals || []) {
      if (!goal || !goal.item || goal.done) { if (goal) out.push({ goal, tree: null, done: true, coming: false, ready: false, credits: 0, blueprintCredits: 0, creditsShort: 0, seconds: 0, crafts: 0, building: 0, mastery: { needed: 0, have: null, short: false }, missing: [] }); continue; }
      const ctx = { missing: new Map(), blueprints: new Set(), prices: new Map(), credits: 0, crafts: 0, building: 0, gathered: opts && opts.gathered, bought: opts && opts.bought, comesWith: opts && opts.comesWith, blueprintPrice: opts && opts.blueprintPrice };
      const tree = expand(goal.item, Math.max(1, Number(goal.count) || 1), index, stock, ctx, 0, [], false);
      const short = Math.max(0, ctx.credits - creditsLeft);
      creditsLeft = Math.max(0, creditsLeft - ctx.credits);
      const missing = [...ctx.missing].map(([id, count]) => ({ id, count, blueprint: ctx.blueprints.has(id), credits: ctx.prices.get(id) || 0 }));
      for (const m of missing) { const a = all.get(m.id) || { id: m.id, count: 0, blueprint: m.blueprint, credits: 0, goals: 0 }; a.count += m.count; a.credits += m.credits; a.goals++; all.set(m.id, a); }
      // The mastery rank the thing asks for (the game data's masteryReq), against the account's.
      const needed = opts && opts.masteryOf ? Number(opts.masteryOf(plainId(goal.item))) || 0 : 0;
      const mastery = { needed, have: mr, short: needed > 0 && mr != null && mr < needed };
      const done = tree.missing === 0 && !tree.building;
      out.push({ goal, tree, done, coming: tree.missing === 0 && tree.building > 0, ready: tree.missing > 0 && tree.ready && short === 0 && !mastery.short, credits: ctx.credits, blueprintCredits: [...ctx.prices.values()].reduce((s, n) => s + n, 0), creditsShort: short,
        seconds: tree.seconds, crafts: ctx.crafts, building: ctx.building, mastery, missing });
    }
    const needed = out.reduce((s, g) => s + g.credits, 0);
    return { goals: out, missing: [...all.values()].sort((a, b) => b.goals - a.goals || b.count - a.count), credits: { needed, held: stock.credits, short: Math.max(0, needed - stock.credits) } };
  }

  // What to do next for one goal's tree: builds whose every part is in hand (deepest first), then what to gather.
  // Returns { build: [node], gather: [node] }.
  function nextSteps(tree) {
    const build = [], gather = [], buy = [];
    const walk = n => {
      if (!n || n.missing <= 0) return;
      if (n.market) { buy.push(n); return; }
      if (n.via) { n.children.forEach(walk); return; }
      if (!n.recipe) { gather.push(n); return; }
      n.children.forEach(walk);
      if (n.children.every(c => c.ready && !c.building)) build.push(n);
    };
    walk(tree);
    return { build, gather, buy };
  }

  // The tree as flat rows for a table: [{ node, depth }].
  function rows(tree) {
    const out = [];
    const walk = (n, depth) => { if (!n) return; out.push({ node: n, depth }); n.children.forEach(c => walk(c, depth + 1)); };
    walk(tree, 0);
    return out;
  }

  // A length of time in plain words: "3 days", "12 hours", "1 day 12 hours", "30 minutes".
  function duration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (!s) return 'no time';
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    const part = (n, w) => n ? n + ' ' + w + PantheonFormat.s(n) : '';
    if (d) return [part(d, 'day'), part(h, 'hour')].filter(Boolean).join(' ');
    if (h) return [part(h, 'hour'), part(m, 'minute')].filter(Boolean).join(' ');
    return m ? part(m, 'minute') : s + ' seconds';
  }

  // ---------- Where a thing is sold (app/data/wiki/vendors.json) ----------
  // The wiki's syndicate and vendor shops, each ware linked to its game ids. Store ids and plain ids are the same item.
  const vendorKey = id => plainId(id).replace('/Lotus/Types/StoreItems/', '/Lotus/Types/');
  // (2026-12-19) A shop table's currency in its one spelling: standing and credits lowercase, whatever the page wrote
  // (the tools write it so: tools/data/update_vendor_table.py, helper/Pantheon.ShopBuilder.ps1); every other currency
  // as named. purchases.js keeps the same rule.
  // (normalise) The rule is the shared vocabulary's (spelledAsCode in app/data/vocab.json).
  const currencyName = c => PantheonVocab.currencyWord(c);
  // Headings a shop page groups its wares under: not a vendor's name.
  const NOT_A_VENDOR = /^(Earlier visits|Last visit \(.*\)|Always stocked|Rotating weekly|General offerings|Always available|Daily offer|Rotating offer|Wares|Other Items|Evergreen (Prime Items|Cosmetics))$/i;
  // table: the file's data ({ shops: { tag: { name } }, wares: [{ s, n, ids, a, p, c, u, r, t, v, o, x, m }] }).
  // Returns { byId: Map(item -> [offer]), byProduct: Map(what a blueprint builds -> [offer]) }, always-sold offers first.
  //   offer: { shop, vendor, name, cost, currency, rank, rankTitle, when ('' always sold, 'baro', 'event', 'rotating'),
  //            note, set (the ware is a set of several things), mastery }
  function vendorIndex(table) {
    const byId = new Map(), byProduct = new Map();
    const shops = (table && table.shops) || {};
    const put = (map, key, offer) => { if (!key) return; if (!map.has(key)) map.set(key, []); map.get(key).push(offer); };
    for (const w of (table && table.wares) || []) {
      if (!w) continue;
      const offer = { shop: (shops[w.s] && shops[w.s].name) || String(w.s || ''), vendor: w.v && !NOT_A_VENDOR.test(w.v) ? String(w.v) : '', name: String(w.n || ''),
        cost: typeof w.c === 'number' ? w.c : null, currency: currencyName(w.u), rank: Number(w.r) || 0, rankTitle: String(w.t || ''), when: String(w.o || ''),
        note: String(w.x || ''), set: !!w.a, mastery: Number(w.m) || 0 };
      for (const id of w.ids || []) put(byId, vendorKey(id), offer);
      if (w.p) put(byProduct, vendorKey(w.p), offer);
    }
    const order = o => (o.when ? 1 : 0) * 1e12 + (o.set ? 1 : 0) * 1e11 + (o.cost == null ? 1e10 : o.cost);
    for (const map of [byId, byProduct]) for (const list of map.values()) list.sort((a, b) => order(a) - order(b));
    return { byId, byProduct };
  }
  // The offers for an item: by its own id, or (for a blueprint) by what it builds.
  function offersFor(vendors, id, productId) {
    if (!vendors) return [];
    return vendors.byId.get(vendorKey(id)) || (productId ? vendors.byProduct.get(vendorKey(productId)) : null) || [];
  }
  // One offer in plain words: "Sold by Steel Meridian, rank General, for 25,000 standing".
  function offerText(o) {
    const who = !o.vendor ? o.shop : o.vendor.startsWith(o.shop) ? o.vendor : o.vendor + ' (' + o.shop + ')';   // ("Ergo Glast (Ergo Glast)" is said once)
    const rank = o.rankTitle ? ', rank ' + o.rankTitle : o.rank ? ', rank ' + o.rank : '';
    const say = p => Math.round(p.cost).toLocaleString(PantheonFormat.locale()) + (p.currency ? ' ' + p.currency : '');
    const price = o.cost == null ? 'a price that varies' : [o].concat(o.also || []).map(say).join(' + ');
    const when = o.when === 'baro' ? ', when Baro brings it' : o.when === 'event' ? ', during its event' : o.when === 'rotating' ? ', when it is in rotation' : '';
    return 'Sold by ' + who + rank + ' for ' + price + when + (o.set ? ' (as part of ' + o.name + ')' : '') + (o.mastery ? ' (mastery rank ' + o.mastery + ')' : '');
  }

  // A clan dojo's research (app/data/wiki/research.json, by name): where a researched thing's blueprint comes from.
  // Returns plain words, or '' when the thing is not researched.
  //   credits: what the blueprint costs there (the wiki's blueprint price for a researched thing is the dojo's).
  function researchText(research, resultName, credits) {
    const row = research && resultName ? research[resultName] : null;
    if (!row || !row.lab) return '';
    return 'Researched in a clan dojo: ' + row.lab + (row.after ? ', after ' + row.after : '') + '; the blueprint is then bought there for ' + (credits > 0 ? Math.round(credits).toLocaleString(PantheonFormat.locale()) + ' credits' : 'credits');
  }

  // The Market (app/data/wiki/market.json, by the name of what a blueprint builds): its blueprint for credits.
  // Returns an offer like a vendor's, or null.
  function marketOffer(market, resultName) {
    const row = market && resultName ? market[resultName] : null;
    if (!row || !(row.bp > 0)) return null;
    return { shop: 'the Market', vendor: '', name: resultName + ' Blueprint', cost: row.bp, currency: 'credits', rank: 0, rankTitle: '', when: '', note: '', set: false, mastery: 0, market: true };
  }

  // What buying the sold parts of a plan would cost. For every missing thing with an always-sold offer, the first
  // (cheapest) one is taken. lookup(id) -> [offer] (the page joins vendors and the Market).
  // account: for what is held: credits, standing and rank per syndicate (summary.standing: [{ name, rank, standing }]),
  // and a currency that is an item, by its name among the resources.
  // Returns { lines: [{ id, count, offer, cost }], totals: [{ currency, shop (for standing), amount, held (null = not
  // known), short, rank: { needed, title, have } or null }] }.
  function purchases(planResult, lookup, account) {
    const lines = [], totals = new Map();
    const standing = new Map(((account && account.summary && account.summary.standing) || []).map(s => [String(s.name).toLowerCase(), s]));
    const byName = new Map(((account && account.resources) || []).map(r => [String(r.name).toLowerCase(), r.count]));
    for (const m of (planResult && planResult.missing) || []) {
      const offer = (lookup(m.id) || []).find(o => !o.when && !o.set && o.cost != null);
      if (!offer) continue;
      lines.push({ id: m.id, count: m.count, offer, cost: offer.cost * m.count });
      // (offer.also: the other currencies of a price in several, as one read from the shop's panel can be)
      for (const part of [offer].concat(offer.also || [])) {
        const isStanding = part.currency === 'standing';
        const key = isStanding ? 'standing|' + offer.shop : part.currency;
        if (!totals.has(key)) totals.set(key, { currency: part.currency, shop: isStanding ? offer.shop : '', amount: 0, held: null, short: 0, rank: null });
        const t = totals.get(key);
        t.amount += part.cost * m.count;
        if (isStanding) {
          const mine = standing.get(offer.shop.toLowerCase());
          if (mine) {
            t.held = Number(mine.standing) || 0;
            if (offer.rank > 0 && (!t.rank || offer.rank > t.rank.needed)) t.rank = { needed: offer.rank, title: offer.rankTitle, have: Number(mine.rank) || 0 };
          }
        } else if (part.currency === 'credits') t.held = account && account.summary ? Number(account.summary.credits) || 0 : null;
        else if (byName.has(String(part.currency).toLowerCase())) t.held = byName.get(String(part.currency).toLowerCase());
      }
    }
    for (const t of totals.values()) t.short = t.held == null ? 0 : Math.max(0, t.amount - t.held);
    return { lines, totals: [...totals.values()].sort((a, b) => b.amount - a.amount) };
  }

  // Baro Ki'Teer today, from the world state's VoidTraders entry ({ from, to, node, items: [ids] }, times in ms).
  // Returns { here, from, to, node, has(id) } or null when the world state has none.
  function baroNow(trader, nowMs) {
    if (!trader || !(trader.to > 0)) return null;
    const here = nowMs >= trader.from && nowMs < trader.to;
    const stock = new Set((trader.items || []).map(vendorKey));
    return { here, from: trader.from, to: trader.to, node: trader.node || '', has: id => stock.has(vendorKey(id)) };
  }

  // The guided path (roadmap E1, s52): one planned goal (a row of plan().goals) as steps in the order they are done,
  // with where the player is. Each part comes after what goes into it: get what is missing, then build, then the
  // next part, and the goal itself last. Steps: { kind: 'mastery' (needed, have) | 'credits' (count) | 'get' (id,
  // count, blueprint) | 'wait' (id, count: it is in the Foundry) | 'build' (id, count, credits, seconds, ready),
  // state: 'here' | 'now' (can also be done now) | 'later' }. `here` is the first step that can be acted on; -1 for
  // a goal already held.
  // (s57, the owner: "Guided path") ctx (optional): { unlocks (app/data/wiki/unlocks.json's data: quests by name with
  // their key, the quests and junctions they ask, Mastery Rank and the blueprints they give; regionResources: planet ->
  // resources), account (PantheonAccount.buildAccount's result: progress.quests [{ type, done }], progress.nodes
  // [{ tag }]), nameOf(id), masteryRank }. With them the path also has the locks on the way:
  //   - a blueprint a quest gives, with the quest not done: the quests before it not done, the junctions they ask that
  //     are not open ('junction': planet, quest) and a Mastery Rank above the player's ('mastery'), then 'quest' (name,
  //     gives), before the blueprint's step;
  //   - a resource that drops only on planets the player has not reached: 'junction' (planets, resource) before it.
  // A planet is reached when the account has done the junction into it ("EarthToMarsJunction"); Earth is where everyone
  // starts. Only the planets a junction opens are judged: a resource that also drops on Lua, Deimos, the Void, the
  // Zariman or the like gets no lock (they open by quests, not junctions). Without an account no lock is shown, and a
  // quest without DE's key on the wiki counts as done (it cannot be checked).
  // Standing ranks and other locks are still not in the path.
  const JUNCTION_PLANETS = ['Mercury', 'Venus', 'Mars', 'Phobos', 'Ceres', 'Jupiter', 'Europa', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Sedna', 'Eris'];
  // The quest that gives a blueprint (by the blueprint's own name or the thing it is a part of: "Chroma Neuroptics").
  // quests: unlocks.json's, by name. Returns { name, give } or null.
  function questGiving(quests, name) {
    const n = String(name || '').replace(/\s+Blueprint$/i, '').trim();
    if (!n) return null;
    for (const [qn, q] of Object.entries(quests || {})) { const give = (q.gives || []).find(gv => n === gv || n.startsWith(gv + ' ')); if (give) return { name: qn, give }; }
    return null;
  }
  function locksFor(ctx) {
    const U = ctx && ctx.unlocks, A = ctx && ctx.account, P = A && A.progress;
    if (!U || !U.quests || !P) return null;
    const doneKeys = new Set((P.quests || []).filter(q => q.done).map(q => q.type));
    const reached = new Set(['Earth']);
    for (const n of P.nodes || []) { const m = /To([A-Za-z]+)Junction$/.exec(n.tag); if (m) reached.add(m[1]); }
    const questDone = name => { const q = U.quests[name]; return !q || !q.key || doneKeys.has(q.key); };
    const nameOf = id => String((ctx.nameOf && ctx.nameOf(id)) || '').replace(/\s+Blueprint$/i, '').trim();
    const questFor = id => questGiving(U.quests, nameOf(id));
    const lockPlanets = id => {
      if (!(P.nodes || []).length || !U.regionResources) return null;
      const n = nameOf(id), where = Object.keys(U.regionResources).filter(pl => (U.regionResources[pl] || []).includes(n));
      if (!where.length || where.some(pl => reached.has(pl) || !JUNCTION_PLANETS.includes(pl))) return null;
      return where;
    };
    return { questDone, questFor, lockPlanets, reached, quest: name => U.quests[name], mr: ctx.masteryRank };
  }

  function path(g, ctx) {
    const steps = [];
    if (!g || !g.tree || g.done) return { steps, here: -1 };
    const L = locksFor(ctx), placed = new Set();
    // The steps a quest needs first, then the quest; returns true when anything before it is still to do.
    const questSteps = (name, gives, depth) => {
      if (!L || depth > 12 || L.questDone(name) || placed.has('q|' + name)) return false;
      placed.add('q|' + name);
      const q = L.quest(name) || {};
      let before = false;
      for (const p of q.quests || []) if (questSteps(p, '', depth + 1)) before = true; else if (!L.questDone(p)) before = true;
      for (const pl of q.junctions || []) {
        if (L.reached.has(pl) || placed.has('j|' + pl)) continue;
        placed.add('j|' + pl); steps.push({ kind: 'junction', planets: [pl], quest: name }); before = true;
      }
      if (q.mr > 0 && L.mr != null && L.mr < q.mr && !placed.has('m|' + q.mr)) { placed.add('m|' + q.mr); steps.push({ kind: 'mastery', needed: q.mr, have: L.mr, quest: name }); before = true; }
      steps.push({ kind: 'quest', name, gives: gives || '', blocked: before });
      return true;
    };
    // (s58, plan 39 B) A goal that ends in a Warframe, weapon, companion or the like needs a free slot of that kind:
    // ctx.slotFor(id) gives its bin ({ label, free }) from the account; a full one is a step of its own.
    const bin = ctx && typeof ctx.slotFor === 'function' ? ctx.slotFor(g.tree.id) : null;
    if (bin && bin.free <= 0) steps.push({ kind: 'slot', label: bin.label, free: bin.free, price: bin.price || null });
    if (g.mastery && g.mastery.short) steps.push({ kind: 'mastery', needed: g.mastery.needed, have: g.mastery.have });
    if (g.creditsShort > 0) steps.push({ kind: 'credits', count: g.creditsShort });
    const got = new Map();
    const walk = n => {
      if (!n) return;
      // ("Any item can be a goal") It comes with other gear: that gear's path, then a closing step saying so.
      if (n.via && n.children && n.children.length) { for (const c of n.children) walk(c); steps.push({ kind: 'with', id: n.id, from: n.via, also: (n.viaAll || []).slice(1) }); return; }
      if (n.missing <= 0) { if (n.building > 0) steps.push({ kind: 'wait', id: n.id, count: n.building }); return; }
      if (n.market) { steps.push({ kind: 'buy', id: n.id, count: n.missing, each: n.market.each, credits: n.market.credits }); return; }
      if (!n.recipe) {
        const seen = got.get(n.id);
        if (seen) { seen.count += n.missing; return; }
        let blocked = false;
        if (L && n.blueprint) { const q = L.questFor(n.id); if (q && questSteps(q.name, q.give, 0)) blocked = true; }
        else if (L) {
          const where = L.lockPlanets(n.id);
          if (where && !placed.has('r|' + where.join())) { placed.add('r|' + where.join()); steps.push({ kind: 'junction', planets: where, resource: n.id }); blocked = true; }
        }
        const s = { kind: 'get', id: n.id, count: n.missing, blueprint: !!n.blueprint, blocked };
        got.set(n.id, s); steps.push(s);
        return;
      }
      for (const c of n.children || []) walk(c);
      steps.push({ kind: 'build', id: n.id, count: Math.max(1, Number(n.recipe.crafts) || 1), credits: Number(n.recipe.credits) || 0, seconds: Number(n.recipe.seconds) || 0, ready: (n.children || []).every(c => c.ready && !c.building) });
    };
    walk(g.tree);
    let here = -1;
    steps.forEach((s, i) => {
      const can = ((s.kind === 'get' || s.kind === 'quest') && !s.blocked) || s.kind === 'mastery' || s.kind === 'credits' || s.kind === 'buy' || s.kind === 'slot' || s.kind === 'junction' || (s.kind === 'build' && s.ready);
      s.state = can ? (here < 0 ? 'here' : 'now') : 'later';
      if (can && here < 0) here = i;
    });
    return { steps, here };
  }

  // ("Read the wiki lines too", 2026-12-18) How gear is got, from the wiki's Acquisition lines
  // (app/data/wiki/acquisition.json: { _licence, data: { name: [line] } }), for gear nothing makes and no shop sells.
  // rows: [{ id, name }] the gear it may name. Returns { buy: Map(id -> { each, text }) for gear the Market sells built
  // for credits ("A built Lex can be purchased from the Market for 50,000 credits."), how: Map(id -> { text, gone })
  // for every other line (gone: only Founders ever had it), licence }.
  const MARKET_LINE = /\b(?:purchased|bought)\s+(?:from|in)\s+the\s+Market\s+for\s+([0-9][0-9,]*)\s+credits\b/i;
  function acquisitionIndex(file, rows) {
    const buy = new Map(), how = new Map();
    const data = (file && file.data) || {};
    const byName = new Map();
    for (const r of rows || []) if (r && r.id && r.name) { const k = String(r.name).toLowerCase(); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(plainId(r.id)); }
    for (const [name, lines] of Object.entries(data)) {
      const ids = byName.get(String(name).toLowerCase());
      const list = (Array.isArray(lines) ? lines : [lines]).map(String).filter(Boolean);
      if (!ids || !list.length) continue;
      const line = list.find(l => MARKET_LINE.test(l));
      for (const id of ids) {
        if (line) buy.set(id, { each: Number(line.match(MARKET_LINE)[1].replace(/,/g, '')), text: line });
        else how.set(id, { text: list.join(' '), gone: list.some(l => /\bFounders?\b/.test(l)) });
      }
    }
    return { buy, how, licence: (file && file._licence) || '' };
  }

  // ---------- Every way a thing is got ("Any item can be a goal", 2026-12-18) ----------
  // The owner: "Any item can be a goal, the path towards completing a goal just has to be true to how an item is acquired."
  // Only what Pantheon's own data says is a way; where it says nothing, the wiki's line is shown and the path is unknown.

  // What gear comes with other gear, from three readings, the game data's first:
  //   1. a companion's description names its weapon ("... utilizing the Vulklok sniper rifle" on Diriga), longest name first
  //      so "Burst Laser Prime" is not also read as "Burst Laser";
  //   2. a weapon with no slot of its own and a companion's very name (a Predasite's or Vulpaphyla's claws);
  //   3. the wiki's Acquisition line "automatically acquired upon obtaining Nautilus" (or claiming, purchasing, crafting):
  //      the gear it names in that sentence, in the order named ("either the Voidrig or the Bonewidow").
  // rows: the catalogue ({ id, name, category, file, entry }); acqFile: app/data/wiki/acquisition.json's data.
  // Returns Map(item id -> { ids: [what it comes with], from: 'game' | 'wiki', text (the wiki's sentence) }).
  const COMPANION = /^Companion$/;
  const CARRIED = /^(Companion weapon|Primary|Secondary|Melee|Arch-gun|Arch-melee)$/;
  const HOLDER = /^(Warframe|Companion|Archwing|Necramech|Amp|Primary|Secondary|Melee|Arch-gun|Arch-melee|Companion weapon)$/;
  const COMES_LINE = /\bautomatically acquired upon (?:obtaining|claiming|purchasing|crafting|building)\b([^.]*)/i;
  const escapeRe = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The names in text, longest first, each read once (its words are blanked once read): [{ name, at }] in text order.
  function namesIn(text, names) {
    let rest = ' ' + String(text || '') + ' ';
    const found = [];
    for (const n of names) {
      const re = new RegExp('(^|[^A-Za-z0-9])' + escapeRe(n) + '(?![A-Za-z0-9])');
      const m = re.exec(rest);
      if (!m) continue;
      const at = m.index + m[1].length;
      found.push({ name: n, at });
      rest = rest.slice(0, at) + ' '.repeat(n.length) + rest.slice(at + n.length);
    }
    return found.sort((a, b) => a.at - b.at);
  }
  function comesWithIndex(rows, acqFile) {
    const out = new Map();
    const list = (rows || []).filter(r => r && r.id && r.name);
    const byName = new Map();
    for (const r of list) if (HOLDER.test(r.category)) { const k = r.name; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(r); }
    const carried = [...new Set(list.filter(r => CARRIED.test(r.category) && r.entry && (r.entry.sentinel || r.category === 'Companion weapon')).map(r => r.name))].sort((a, b) => b.length - a.length);
    const put = (id, ids, from, text) => { const key = plainId(id); if (!out.has(key) && ids.length) out.set(key, { ids: ids.map(plainId), from, text: text || '' }); };
    // 1. Companions' descriptions.
    for (const c of list) {
      if (!COMPANION.test(c.category) || !c.entry || !c.entry.description) continue;
      for (const hit of namesIn(c.entry.description, carried)) for (const w of byName.get(hit.name) || []) if (CARRIED.test(w.category)) put(w.id, [c.id], 'game');
    }
    // 2. A slotless weapon with a companion's name.
    const companions = new Map();
    for (const c of list) if (COMPANION.test(c.category) && !companions.has(c.name)) companions.set(c.name, c.id);
    for (const w of list) if ((w.file === 'ExportWeapons' || w.list === 'ExportWeapons') && w.entry && w.entry.slot === undefined && companions.has(w.name)) put(w.id, [companions.get(w.name)], 'game');
    // 3. The wiki's line.
    const data = (acqFile && acqFile.data) || {};
    const holders = [...byName.keys()].sort((a, b) => b.length - a.length);
    for (const [name, lines] of Object.entries(data)) {
      const own = byName.get(name);
      if (!own) continue;
      for (const line of Array.isArray(lines) ? lines : [lines]) {
        const m = COMES_LINE.exec(String(line));
        if (!m) continue;
        const named = namesIn(m[1], holders.filter(h => h !== name)).map(h => (byName.get(h.name) || [])[0]).filter(Boolean);
        if (named.length) for (const r of own) put(r.id, named.map(x => x.id), 'wiki', String(line));
        break;
      }
    }
    return out;
  }

  // The game's own shop list (app/data/game/vendor-prices.json's items: store item -> [{ at, credits, platinum, items,
  // standing, rank, limit, weekly, random }]), for one item. A Nightwave intermission's shop, an event's and Baro's come
  // and go ('timed'); the rest are always there.
  const gameKey = id => vendorKey(id);
  function gameShopOffers(items, id) {
    if (!items) return [];
    const list = items[gameKey(id)] || items[plainId(id)] || items[String(id)] || [];
    return list.filter(o => o && o.at && !o.random).map(o => Object.assign({}, o, {
      when: /^RadioLegion/.test(o.at) ? 'nightwave' : /VoidTrader|BaroKiTeer/i.test(o.at) ? 'baro' : /Event|Halloween|Valentines|WaterFight|Anniversary/i.test(o.at) ? 'event' : '' }));
  }
  // A game shop's tag in plain words: the wiki's name for it when there is one ("CetusSyndicate" -> "Ostrons"), else its
  // tag's words ("PetVendorManifest" -> "Pet Vendor").
  function gameShopName(tag, shopNames) {
    if (shopNames && shopNames[tag]) return shopNames[tag];
    if (/^RadioLegion/.test(tag)) return 'Nightwave Cred Offerings';
    return String(tag).replace(/(Manifest|Syndicate)$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
  }
  // One game-shop offer in plain words: "Sold by Ostrons, rank 3, for 5,000 standing".
  function gameShopText(o, shopNames, nameOf) {
    const num = n => Math.round(Number(n) || 0).toLocaleString(PantheonFormat.locale());
    const price = [];
    if (o.standing && o.standing.cost > 0) price.push(num(o.standing.cost) + ' standing');
    if (o.credits > 0) price.push(num(o.credits) + ' credits');
    if (o.platinum > 0) price.push(num(o.platinum) + ' platinum');
    for (const it of o.items || []) if (it && it.type) price.push(num(typeof it.count === 'object' ? it.count.max : it.count) + ' × ' + ((nameOf && nameOf(it.type)) || (typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(it.type) : String(it.type).split('/').pop())));
    const when = o.when === 'nightwave' ? ', while that Nightwave offering is up' : o.when === 'event' ? ', during its event' : o.when === 'baro' ? ', when Baro brings it' : '';
    return 'Sold by ' + gameShopName(o.at, shopNames) + (o.rank > 0 ? ', rank ' + o.rank + (price.length ? ',' : '') : '') + (price.length ? ' for ' + price.join(' and ') : '') + (o.weekly ? ' (once a week)' : '') + when;
  }

  // Every way one thing is got, from what Pantheon holds. src: { name (the thing's name), index (recipeIndex), vendors
  // (vendorIndex), gameShops (vendor-prices.json's items), comesWith(id), bought(id), how(id) (acquisitionIndex),
  // drops(name) -> [source] (PantheonDrops.sourcesFor), quests (unlocks.json's quests), market (market.json's data),
  // trade(name) -> { median } or null (a price asked from the trade site this visit) }.
  // Returns [way], each { kind, ... }:
  //   'build' (a Foundry recipe makes it), 'buy' (the Market sells it built for credits: each), 'with' (it comes with
  //   ids), 'shop' (always sold: offer from the wiki's shops, or game from the game's list), 'baro' / 'timed' (sold only
  //   when Baro visits, during an event or a Nightwave offering), 'drop' (sources) or 'vaulted' (only vaulted relics hold
  //   it), 'quest' (a quest's reward: quest), 'plat' (the Market for platinum), 'trade' (other players: platinum),
  //   'gone' (the wiki says it can no longer be got: text) and 'how' (the wiki's line, with no path Pantheon can follow).
  // Only research a blueprint needs is not here: that is the blueprint's (researchText).
  const REACH = new Set(['build', 'buy', 'with', 'shop', 'baro', 'timed', 'drop', 'vaulted', 'quest', 'plat', 'trade']);
  function waysOf(id, src) {
    const s = src || {}, ways = [], name = String(s.name || '');
    id = plainId(id);
    const made = s.index && s.index.byResult.get(id);
    if (made && made.length) ways.push({ kind: 'build', recipe: made[0].uniqueName });
    const bought = s.bought ? s.bought(id) : null;
    if (bought && bought.each > 0) ways.push({ kind: 'buy', each: bought.each, text: bought.text || '' });
    const comes = s.comesWith ? s.comesWith(id) : null;
    if (comes && comes.ids && comes.ids.length) ways.push({ kind: 'with', ids: comes.ids.slice(), from: comes.from, text: comes.text || '' });
    const offers = s.vendors ? offersFor(s.vendors, id) : [];
    for (const o of offers) ways.push({ kind: !o.when ? 'shop' : o.when === 'baro' ? 'baro' : 'timed', offer: o });
    // (The game's own list stands in where the wiki's shop pages sell nothing.)
    if (!offers.length) for (const o of gameShopOffers(s.gameShops, id)) ways.push({ kind: !o.when ? 'shop' : o.when === 'baro' ? 'baro' : 'timed', game: o });
    const sources = name && s.drops ? s.drops(name) || [] : [];
    if (sources.length) ways.push({ kind: sources.every(x => x && x.vaulted) ? 'vaulted' : 'drop', sources });
    const lower = name.toLowerCase();
    if (lower) for (const [quest, q] of Object.entries(s.quests || {})) if ((q && q.reward || []).some(r => String(r).toLowerCase() === lower)) ways.push({ kind: 'quest', quest });
    const m = s.market && name ? s.market[name] : null;
    if (m && m.plat > 0) ways.push({ kind: 'plat', platinum: m.plat });
    const t = s.trade && name ? s.trade(name) : null;
    if (t && t.median > 0) ways.push({ kind: 'trade', platinum: t.median });
    const h = s.how ? s.how(id) : null;
    if (h && h.text) ways.push({ kind: h.gone ? 'gone' : 'how', text: h.text });
    return ways;
  }
  // A way Pantheon can follow: anything but 'gone' and 'how'.
  function reachable(ways) { return (ways || []).some(w => REACH.has(w.kind)); }
  // A way in plain words, for the kinds the page does not word itself (it words the wiki's shop offers and the drops).
  // nameOf(id) -> name; shopNames: the wiki's shop names by tag.
  function wayText(w, nameOf, shopNames) {
    const nm = id => (nameOf && nameOf(id)) || (typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(id) : String(id).split('/').pop());
    const num = n => Math.round(Number(n) || 0).toLocaleString(PantheonFormat.locale());
    switch (w && w.kind) {
      case 'with': return 'Comes with ' + w.ids.map(nm).join(' or ') + ': owning ' + (w.ids.length > 1 ? 'any of them' : 'it') + ' finishes this';
      case 'quest': return 'A reward of the quest ' + w.quest;
      case 'plat': return 'The Market sells it for ' + num(w.platinum) + ' platinum';
      case 'trade': return 'Trade with players: about ' + num(w.platinum) + ' platinum (the trade site\'s median)';
      case 'gone': return 'Can no longer be got';
      case 'shop': case 'baro': case 'timed': return w.game ? gameShopText(w.game, shopNames, nameOf) : '';
      default: return '';
    }
  }

  const api = { acquisitionIndex, comesWithIndex, waysOf, reachable, wayText, gameShopOffers, gameShopText, recipeIndex, stockOf, plan, nextSteps, rows, duration, plainId, vendorIndex, currencyName, offersFor, offerText, marketOffer, purchases, baroNow, researchText, questGiving, path };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonGoals = api;
})(typeof window !== 'undefined' ? window : globalThis);
