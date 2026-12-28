// Hephaestus' benches against your own things, when those change: what the loadout's Warframe gives after the account is
// read again, the Forma table after a build was saved again, a Riven's own polarity, a share code after a save, Jade's
// second aura, the Focus ways, a loadout changed while it was being saved, and the Plexus tray's "Remove all".
// Runs the real functions from app/js against made-up answers. Sends nothing.
// Run: node tests/js/bench-own-flow.node.js   (exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'js', f), 'utf8').replace(/\r\n/g, '\n');
const fn = (src, head) => { const a = src.indexOf('\n' + head), b = a < 0 ? -1 : src.indexOf('\n}\n', a); if (b < 0) throw new Error('not found: ' + head); return src.slice(a, b + 3); };
const line = (src, head) => { const a = src.indexOf('\n' + head); if (a < 0) throw new Error('not found: ' + head); return src.slice(a, src.indexOf('\n', a + 1)) + '\n'; };
const ok = [], bad = [];
const check = (name, good, note) => (good ? ok : bad).push(name + (good ? '' : ': ' + JSON.stringify(note === undefined ? null : note)));
const forgeJs = read('hephaestus.js'), loadoutJs = read('hephaestus-loadout.js'), frameJs = read('hephaestus-frame.js'), plannerJs = read('frame-planner-ui.js'), railJs = read('hephaestus-railjack.js');

// A page element that only keeps what it was given.
const el = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids, value: '', on: {}, addEventListener(t, f) { this.on[t] = f; }, replaceChildren(...k) { this.kids = k; }, append(...k) { this.kids.push(...k); } });
const all = (node, want) => (!node || typeof node !== 'object' ? [] : (want(node) ? [node] : []).concat(...(node.kids || []).map(k => all(k, want))));
const run = (code, more) => { const box = Object.assign({ console, el, wiki: { abilities: {} }, catalogueBuild: 'b1', account: null }, more); vm.createContext(box); vm.runInContext(code, box); return box; };
const mod = (id, more) => Object.assign({ uniqueName: id, name: id, levelStats: [{}, {}, {}, {}], fusionLimit: 3 }, more || {});
const byId = list => new Map(list.map(m => [m.uniqueName, m]));
const AURA1 = mod('/aura/one'), AURA2 = mod('/aura/two'), VITALITY = mod('/mod/a'), FIBER = mod('/mod/b');
const idx = { modById: byId([VITALITY, FIBER]), auraById: byId([AURA1, AURA2]), arcaneById: new Map(), stanceById: new Map(), byId: new Map() };
// The engines' parts these functions call, giving back what they were asked with.
const engines = {
  PantheonFramePlanner: { emptyBuild: () => ({ mods: [], aura: null, aura2: null, exilus: null, arcanes: [], shards: [], helminth: null }),
    measure: (ctx, b) => { const names = b.mods.concat([b.aura, b.aura2]).filter(Boolean).map(s => s.mod.uniqueName); return { detail: { abilityStats: { names, shards: b.shards.length }, frameStats: { stats: { health: 100 * names.length + b.shards.length } } } }; } },
  PantheonBlocks: { maxRank: () => 3 }, PantheonAbilities: { statsForKey: s => s, helminth: () => [] }, PantheonKitSynergy: { kitOf: () => [{ key: 1, name: 'Roar', ability: { name: 'Roar' } }] },
  PantheonAbilityMeasures: { measure: (a, stats) => ({ gives: stats.names.join() }) }, PantheonLoadout: { abilityBuffs: list => list.map(x => ({ ability: 'Roar', gives: x.gives })), SLOT_LABEL: {} },
  framePlannerCtx: () => ({}), forgeAugmentBuffs: () => ({ list: [], names: [] }), frameFocus: () => ({ effects: [] }), frameFocusKept: { key: 'none' }
};

(async () => {
  // The loadout's Warframe.
  { const cfg = { config: 0, mods: [{ type: VITALITY.uniqueName, rank: 3 }], aura: { type: AURA1.uniqueName, rank: 3 }, extra: [], arcanes: [] };
    const own = { id: 'f1', shards: [], builds: [cfg] }, thing = { name: 'Made-up', frame: { name: 'Made-up' }, own };
    const box = run(line(loadoutJs, 'const forgeLoadoutBuffCache') + fn(loadoutJs, 'function forgeLoadoutWearer(') + fn(loadoutJs, 'function forgeLoadoutAbilityBuffs('), Object.assign({}, engines, { forgeLoadoutThing: () => thing, forgeLoadoutCfgOf: t => t.own.builds[0] }));
    const cache = () => vm.runInContext('forgeLoadoutBuffCache', box);
    box.forgeLoadoutAbilityBuffs(idx);
    check('loadout: the Warframe as it is', cache().frame.health === 200, cache().frame);
    thing.own = { id: 'f1', shards: [{ colour: 'Azure', stat: 'Health' }], builds: [Object.assign({}, cfg, { mods: cfg.mods.concat([{ type: FIBER.uniqueName, rank: 1 }]) })] };
    const after = box.forgeLoadoutAbilityBuffs(idx);
    check('loadout: other mods and a shard on the same config, once the account is read again', cache().frame.health === 301 && /mod\/b/.test(after[0].gives), [cache().frame, after]);
    thing.own.builds[0].extra = [{ type: AURA2.uniqueName, rank: 3 }];
    check('loadout: a second aura counts for its abilities', /aura\/two/.test(box.forgeLoadoutAbilityBuffs(idx)[0].gives), cache());
    const kept = box.forgeLoadoutAbilityBuffs(idx);
    check('loadout: worked out once while nothing changed', kept === box.forgeLoadoutAbilityBuffs(idx)); }

  // The Warframe bench.
  { const frameForge = { mods: [], aura: null, aurab: null, exilus: null, arcanes: [], shards: [], helminth: null, invigorations: {} };
    const box = run(line(frameJs, 'const frameForgeBuffCache') + fn(frameJs, 'function frameForgeAbilityBuffs('), Object.assign({}, engines, { frameForge,
      frameForgeEngineBuild: () => ({ mods: [], aura: null, aura2: frameForge.aurab && { mod: AURA2, rank: 3 }, shards: [] }) }));
    box.frameForgeAbilityBuffs(idx, { id: 'f', name: 'Made-up' });
    frameForge.aurab = { id: AURA2.uniqueName, rank: 3 };
    check('Warframe bench: a second aura put on changes its ability buffs', box.frameForgeAbilityBuffs(idx, { id: 'f', name: 'Made-up' })[0].gives === AURA2.uniqueName); }

  // The Focus ways.
  { const box = run(line(plannerJs, 'const frameFocusKept').replace('const ', 'var ') + fn(plannerJs, 'function frameFocus()'), { frameFocusSchool: () => 'Zenurik', gameFiles: { ExportUpgrades: { ExportFocusUpgrades: [1] } },
      PantheonAmp: { focusForWarframe: (t, ways) => ({ effects: ways.map(w => w.type) }) }, account: { summary: { focus: { ways: [{ type: 'one', level: 3 }, { type: 'two', level: 1 }] } } } });
    box.frameFocus();
    box.account = { summary: { focus: { ways: [{ type: 'three', level: 2 }, { type: 'two', level: 2 }] } } };
    check('Focus: other ways with the same number of levels are other ways', box.frameFocus().effects.join() === 'three,two', box.frameFocus()); }

  // A weapon opened from your own config.
  { const rivenType = { uniqueName: '/riven', name: 'Rifle Riven Mod', upgradeEntries: [] };
    const box = run(fn(forgeJs, 'function forgeFromEquipped('), { forge: { conditions: {}, use: {} }, CONFIG_LETTERS: ['A'], forgeRivenType: () => rivenType, forgeOwnPerks: () => null, forgeFromLoadout: () => null,
      forgePlaceOwn: () => box.forge.riven && box.forge.riven.polarity, PantheonRiven: { decode: () => [] }, PantheonWeapon: { arcaneSlotFits: () => false, arcaneSlotCount: () => 1 }, account: { rivens: [{ id: 'r1', rank: 8, polarity: 'AP_ATTACK' }] } });
    box.forgeFromEquipped(idx, { name: 'Made-up' }, {}, { config: 0, mods: [{ riven: 'r1' }], arcanes: [] });
    check('your config: the Riven keeps its own polarity', box.forge.riven.polarity === 'AP_ATTACK' && box.forge.polarities === 'AP_ATTACK', box.forge.riven); }
  { const code = /pick\.addEventListener\('change', \(\) => (\{\s*const r = owned\[[\s\S]*?\n {6}\})\);/.exec(forgeJs)[1];
    const box = run('function go() ' + code, { owned: [{ polarity: 'AP_DEFENSE' }], pick: { value: '0' }, entries: [], forge: { riven: { rank: 8, stats: [] }, mods: [] }, PantheonRiven: { decode: () => ['x'] }, drawSlots() {}, recompute() {} });
    box.go();
    check('a Riven filled in from one of yours brings its polarity', box.forge.riven.polarity === 'AP_DEFENSE' && box.forge.riven.stats.length === 1, box.forge.riven); }

  // Jade's two auras, on a weapon.
  { const box = run(fn(forgeJs, 'function forgeFromFrame('), { forge: { conditions: {}, use: {}, twoAuras: true, aura2: { id: 'old', rank: 0 } }, PantheonWeapon: { frameArcaneFits: () => false, auraFits: a => a === AURA2, shardsFor: () => [] } });
    const cfg = { mods: [], exilus: null, aura: { type: AURA1.uniqueName, rank: 3 }, extra: [{ type: '/else' }, { type: AURA2.uniqueName, rank: 3 }], arcanes: [] };
    const got = box.forgeFromFrame(idx, {}, cfg, null);
    check('the second aura reaches the weapon', box.forge.twoAuras === true && box.forge.aura2 && box.forge.aura2.id === AURA2.uniqueName && box.forge.aura2.rank === 3 && box.forge.aura === null && got.aura === AURA2.name, [box.forge.aura2, got]);
    box.forgeFromFrame(idx, {}, Object.assign({}, cfg, { extra: undefined }), null);
    check('a Warframe with one aura leaves no second one', box.forge.aura2 === null && box.forge.twoAuras === false); }

  // The Forma table.
  { const box = run(fn(forgeJs, 'function forgeFormaTry('), { FORGE_SLOTS: 8, forgeFormaPlan: { weapon: 'w', from: 'own', move: false, own: true, off: {} }, forgeFormaRedraw() {}, PantheonFormat: { word: (n, a, b) => (n === 1 ? a : b) } });
    const C = { PICKABLE: [], polarityMark: () => '', polarityName: p => p, drain: m => ({ drain: m.cost, fit: '' }) };
    const used = cost => { const t = box.forgeFormaTry(C, {}, [{ id: 'b1', name: 'Mine', slots: cost.map((c, i) => ({ slot: 'm' + i, mod: { name: 'M' + i, cost: c }, rank: 0 })) }], {}, 60, { ok: false }, x => x);
      return all(t, n => n.attrs['data-forma-room']).map(n => n.attrs['data-forma-room']).join(); };
    check('Forma table: a build as saved', used([10]) === '50');
    const again = used([10, 20]);
    check('Forma table: the same build saved again with another mod', again === '30', again); }

  // Share codes.
  { const box = run(line(forgeJs, 'const forgeShare =').replace('const ', 'var ') + fn(forgeJs, 'function forgeShareSection('), { forgeBuilds: [{ id: 'b1', name: 'one', weapon: 'w' }], PantheonShare: { encode: (k, b) => 'PAN1.' + k + b.name }, framePlannerFrames: () => [],
      forgeOverframeLinkBox: () => null, forgeOverframeBox: () => null, forgeTextBox: () => null, forgeLinkBox: () => null });
    for (const m of new Set(fn(forgeJs, 'function forgeShareSection(').match(/\bforge[A-Z]\w*(?=\()/g))) if (!box[m]) box[m] = () => null;
    const section = box.forgeShareSection(idx, () => {}), code = () => (all(section, n => n.attrs['aria-label'] === 'Share code')[0] || {}).value;
    const sel = all(section, n => n.attrs['aria-label'] === 'Build to share')[0]; sel.value = 'Wb1'; sel.on.change();
    check('share: the picked build\'s code', code() === 'PAN1.Wone', code());
    box.forgeBuilds = [{ id: 'b1', name: 'two', weapon: 'w' }]; box.forgeShare.redraw();
    check('share: the code follows the build saved again', code() === 'PAN1.Wtwo', code());
    box.forgeBuilds = []; box.forgeShare.redraw();
    check('share: no code for a build that is gone', !code(), code()); }

  // A loadout saved.
  { let answer; const lo = { name: 'A', focus: '', slots: { primary: { itemId: 'one' } } };
    const box = run(fn(loadoutJs, 'async function forgeLoadoutSaveOwn('), { forgeLoadout: { lo, saveName: 'A', pantheonId: 'p1' }, forgeLoadoutRedraw() {}, newBuildId: () => 'n', formatLocalMinute: () => 'now', PantheonLoadout: { SLOT_LABEL: {} },
      forgeLoadoutLinkBuilds: () => [], loadPantheonLoadouts: async () => {}, postJson: () => new Promise(r => { answer = r; }) });
    let done = box.forgeLoadoutSaveOwn(false); answer({ loadout: { id: 'p1', name: 'A', savedAt: 1 } }); await done;
    check('loadout saved: it is Pantheon\'s own now', box.forgeLoadout.lo.source === 'own' && box.forgeLoadout.lo.slots.primary.itemId === 'one' && box.forgeLoadout.pantheonId === 'p1', box.forgeLoadout);
    done = box.forgeLoadoutSaveOwn(false); box.forgeLoadout.lo = { name: 'A', slots: { primary: { itemId: 'two' } } }; answer({ loadout: { id: 'p1', name: 'A', savedAt: 1 } }); await done;
    check('loadout saved: a slot changed meanwhile stays changed', box.forgeLoadout.lo.slots.primary.itemId === 'two', box.forgeLoadout.lo);
    done = box.forgeLoadoutSaveOwn(false); box.forgeLoadout.lo = null; answer({ loadout: { id: 'p1', name: 'A', savedAt: 1 } }); await done;
    check('loadout saved: another account\'s bench does not get it', box.forgeLoadout.lo === null, box.forgeLoadout.lo); }

  // A build saved while another one is opened: the next save must not write the new one over the old one's id.
  { let answer; const post = () => new Promise(r => { answer = r; });
    const code = frameJs.slice(frameJs.indexOf("const kept = (await postJson('/api/framebuilds/save', snap)).build;"), frameJs.indexOf('} catch (e) { frameForge.message = \'Couldn\\\'t save the build.')), before = /\n( {4}const held = .*)\n/.exec(frameJs);
    const box = run('async function go() { const snap = { frame: frameForge.frameId };\n' + (before ? before[1] : '') + '\n' + code + '}', { postJson: post, frameBuilds: [], frameForge: { frameId: 'f', buildId: '', name: 'A', notes: '' } });
    let done = box.go(); answer({ build: { id: 'x', name: 'A' } }); await done;
    check('Warframe build saved: the bench holds it', box.frameForge.buildId === 'x');
    done = box.go(); Object.assign(box.frameForge, { buildId: 'y', name: 'B' }); answer({ build: { id: 'x', name: 'A' } }); await done;
    check('Warframe build saved: another one opened meanwhile keeps its own id', box.frameForge.buildId === 'y' && box.frameForge.name === 'B', box.frameForge);
    const compJs = read('hephaestus-companion.js'), from = compJs.indexOf('  const save = async asNew => {'), state = { id: 'c', buildId: '', name: 'A', mods: [], wmods: [], frame: {}, pols: [] };
    const comp = run('var ' + compJs.slice(from, compJs.indexOf('\n  };\n', from) + 6).replace(/^\s*const /, ''), { state, now: () => ({ uniqueName: 'c' }), redraw() {}, newBuildId: () => 'n', weaponOf: () => null, isBeast: () => false, postJson: post, def: { id: 'companion' }, C: () => ({ heldPolarities: () => [], slotsOf: () => 10 }), formatLocalMinute: () => 'now', loadGearBuilds: async () => {} });
    done = comp.save(false); answer({ build: { savedAt: 1 } }); await done;
    check('companion build saved: the bench holds it', state.buildId === 'n');
    done = comp.save(false); Object.assign(state, { buildId: 'y', name: 'B' }); answer({ build: { savedAt: 1 } }); await done;
    check('companion build saved: another one opened meanwhile keeps its own id', state.buildId === 'y', state); }
  { let refuse; const from = forgeJs.indexOf('  const save = async asNew => {');
    const box = run('var ' + forgeJs.slice(from, forgeJs.indexOf('\n  };\n', from) + 6).replace(/^\s*const /, ''), { forge: { weaponId: 'w', name: 'A', buildId: null }, saveMsg: {}, nameBox: {}, newBuildId: () => 'n', forgeToSaved: () => ({}), postJson: () => new Promise((r, no) => { refuse = no; }), loadForgeBuilds: async () => {}, drawLibrary() {} });
    let done = box.save(false); refuse(new Error('no')); await done;
    check('weapon build not saved: it has no id yet', box.forge.buildId === null);
    done = box.save(false); box.forge.buildId = 'y'; refuse(new Error('no')); await done;
    check('weapon build not saved: another one opened meanwhile keeps its own id', box.forge.buildId === 'y', box.forge); }

  // The benches' list of weapons.
  { const box = run('var forgeIndex = null;' + fn(forgeJs, 'function buildForgeIndex()'), { forgeWikiAlias() {}, forgeList: () => [], forgeBenchWeapons: () => [], forgeWikiOnlyWeapons: () => [], forgeClawsWeapons: () => [], forgeModularFromId: () => null, forgeBuilds: [], gameFiles: null,
      forgeModularWeapons: () => box.account.arsenal.map(a => ({ uniqueName: a.parts, name: a.parts })), account: { mods: [], arsenal: [{ parts: 'one' }] } });
    const first = box.buildForgeIndex();
    check('weapon list: kept while the account is the same', first === box.buildForgeIndex());
    box.account = { mods: [], arsenal: [{ parts: 'two' }] };
    check('weapon list: a Kitgun made in place of another is in it', !!box.buildForgeIndex().byId.get('two')); }

  // The Plexus tray, on one tab.
  { const code = /onRemoveAll: \(\) => (\{ .*? \}) \}\)\);/.exec(railJs)[1];
    const S = { build: { aura: [1], integrated: [1, 2], battle: [3], tactical: [4] } }, empty = () => ({ aura: [null], integrated: [null, null], battle: [null], tactical: [null] });
    const box = run('function go() ' + code, { S, P: { empty }, tab: { groups: ['battle'] }, railjackForgeKeep() {}, railjackForgeRedraw() {} });
    box.go();
    check('Plexus: "Remove all" on the Battle tab leaves the other tabs', JSON.stringify(box.S.build) === '{"aura":[1],"integrated":[1,2],"battle":[null],"tactical":[4]}', box.S.build); }

  for (const b of bad) console.log('FAIL ' + b);
  console.log('Hephaestus and your own things: ' + ok.length + ' of ' + (ok.length + bad.length) + ' passed');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
