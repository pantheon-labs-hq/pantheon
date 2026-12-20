// Tests for the Mods tab's list and counts (app/js/game-mods.js, 2026-12-20 Mods tab pass): the cards' list is kept
// per account and catalogue, and the kind tabs' counts, taken in one pass, are the ones the tab itself shows. The file
// is read and run with its own account and catalogue (made-up mods), so the page's globals are not touched.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const load = () => {
    const src = read('/js/game-mods.js');
    if (!src) return null;
    const rows = new Map();
    // eslint-disable-next-line no-new-func
    const api = new Function('gameScreenRow', 'let account = null, catalogueById = null;\n' + src +
      '\nreturn { use: (a, c) => { account = a; catalogueById = c; }, gmItems, gmView, gmTabCounts, GM_TABS };')(id => rows.get(id) || null);
    return { api, rows };
  };
  // Made-up mods: a Warframe mod, an aura, an augment, a rifle mod, an exilus pistol mod and a melee stance.
  const ENTRIES = [
    ['/Lotus/Upgrades/Mods/Warframe/MadeUpVigor', { type: 'WARFRAME', compatName: 'WARFRAME', rarity: 'RARE', polarity: 'AP_DEFENSE', fusionLimit: 5 }],
    ['/Lotus/Upgrades/Mods/Aura/MadeUpAura', { type: 'AURA', compatName: 'WARFRAME', rarity: 'UNCOMMON', polarity: 'AP_POWER', fusionLimit: 5 }],
    ['/Lotus/Upgrades/Mods/Warframe/MadeUpAugment', { type: 'WARFRAME', compatName: 'Madeupframe', rarity: 'RARE', polarity: 'AP_ATTACK', fusionLimit: 3 }],
    ['/Lotus/Upgrades/Mods/Rifle/MadeUpBarrel', { type: 'PRIMARY', compatName: 'RIFLE', rarity: 'COMMON', polarity: 'AP_ATTACK', fusionLimit: 10 }],
    ['/Lotus/Upgrades/Mods/Pistol/MadeUpSight', { type: 'SECONDARY', compatName: 'PISTOL', rarity: 'UNCOMMON', polarity: 'AP_TACTIC', fusionLimit: 5, isUtility: true }],
    ['/Lotus/Upgrades/Mods/Stance/MadeUpForm', { type: 'STANCE', compatName: 'SWORD', rarity: 'RARE', polarity: 'AP_DEFENSE', fusionLimit: 3 }]
  ];
  const catalogue = () => new Map(ENTRIES.map(([id, e]) => [id, { id, entry: Object.assign({ uniqueName: id, name: id.split('/').pop() }, e) }]));
  const mod = (type, copies, bestRank, groups) => ({ kind: 'Mod', type, name: type.split('/').pop().replace('MadeUp', 'Made-up '), copies, bestRank, groups });
  const account = () => ({ mods: [
    mod(ENTRIES[0][0], 3, 5, [{ rank: 5, count: 1, added: 3 }, { rank: 0, count: 2, added: 1 }]),
    mod(ENTRIES[1][0], 1, 2),
    mod(ENTRIES[2][0], 2, 3, [{ rank: 3, count: 1, added: 2, installed: true }, { rank: 0, count: 1, added: 0 }]),
    mod(ENTRIES[3][0], 4, 0),
    mod(ENTRIES[4][0], 1, 5),
    mod(ENTRIES[5][0], 2, 1),
    mod('/Lotus/Upgrades/Mods/Warframe/MadeUpUnlisted', 2, 0)
  ], rivens: [], veiledRivens: [] });

  T('Mods tab: the cards are kept per account and catalogue, and a new account or catalogue gives a fresh list', () => {
    const t = load();
    if (!t) throw new Error('game-mods.js not read');
    const problems = [], { api, rows } = t, acc = account(), cat = catalogue();
    for (const [id, r] of cat) rows.set(id, r);
    api.use(acc, cat);
    const first = api.gmItems();
    if (first.length !== 9) problems.push('cards: ' + first.length + ', not 9');
    if (api.gmItems() !== first) problems.push('the same account and catalogue gave a new list');
    // a new reading of the account (a copy with one more mod) misses
    const more = JSON.parse(JSON.stringify(acc)); more.mods.push(mod(ENTRIES[3][0].replace('Barrel', 'Stock'), 1, 0));
    api.use(more, cat);
    const second = api.gmItems();
    if (second === first || second.length !== 10) problems.push('a changed account gave ' + (second === first ? 'the kept list' : second.length + ' cards, not 10'));
    // a new catalogue (the game data read again) misses too
    const cat2 = catalogue();
    api.use(more, cat2);
    if (api.gmItems() === second) problems.push('a new catalogue gave the kept list');
    // the first account again with its own catalogue: its list is still kept
    api.use(acc, cat);
    if (api.gmItems() !== first) problems.push('the first account\'s list was not kept');
    api.use(null, null);
    if (api.gmItems().length !== 0) problems.push('no account gave cards');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('Mods tab: the kind tabs\' counts, taken in one pass, are what each tab shows, under every filter and game mode', () => {
    const t = load();
    if (!t) throw new Error('game-mods.js not read');
    const problems = [], { api, rows } = t, cat = catalogue();
    for (const [id, r] of cat) rows.set(id, r);
    api.use(account(), cat);
    const items = api.gmItems();
    const states = [
      { tab: 'ALL', words: '', sort: 'duplicates', showMaxed: true, rarity: 'all', polarity: 'all', mode: 'universal' },
      { tab: 'WARFRAME', words: 'vigor', sort: 'name', showMaxed: false, rarity: 'all', polarity: 'all', mode: 'universal' },
      { tab: 'PRIMARY', words: '', sort: 'rank', showMaxed: true, rarity: 'RARE', polarity: 'all', mode: 'coop' },
      { tab: 'ALL', words: '', sort: 'price', showMaxed: true, rarity: 'all', polarity: 'AP_ATTACK', mode: 'conclave' }
    ];
    for (const s of states) {
      const n = api.gmTabCounts(items, s);
      for (const tab of api.GM_TABS) {
        const want = api.gmView(items, Object.assign({}, s, { tab, words: '' })).length;
        if (n[tab] !== want) problems.push(JSON.stringify(s) + ' ' + tab + ': ' + n[tab] + ', the tab shows ' + want);
      }
    }
    // a few known counts, so the test is not two wrong answers agreeing
    const n = api.gmTabCounts(items, states[0]);
    const want = { ALL: 9, WARFRAME: 6, AURA: 1, AUGMENT: 2, PRIMARY: 1, SECONDARY: 1, EXILUS: 1, STANCE: 1, DUPLICATES: 7 };
    for (const k of Object.keys(want)) if (n[k] !== want[k]) problems.push(k + ': ' + n[k] + ', not ' + want[k]);
    if (api.gmView(items, states[0]).length !== 9) problems.push('the view lost cards');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
