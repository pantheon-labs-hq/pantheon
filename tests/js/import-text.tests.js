// Tests for a build read out of pasted text (app/js/engine/import-text.js).
'use strict';

(function (T) {
  const I = window.PantheonImportText;
  const items = [{ id: '/Lotus/W/Braton', name: 'Braton', kind: 'W' }, { id: '/Lotus/W/BratonPrime', name: 'Braton Prime', kind: 'W' }, { id: '/Lotus/F/Mesa', name: 'Mesa', kind: 'F' }];
  const mods = [{ id: '/Lotus/M/Serration', name: 'Serration' }, { id: '/Lotus/M/PrimedSerration', name: 'Primed Serration' }, { id: '/Lotus/M/Split', name: 'Split Chamber' },
    { id: '/Lotus/M/Waltz', name: "Mesa's Waltz" }, { id: '/Lotus/M/FlowA', name: 'Flow' }, { id: '/Lotus/M/FlowB', name: 'Flow' }, { id: '/Lotus/M/Aura', name: 'Corrosive Projection' }, { id: '/Lotus/M/Exi', name: 'Power Drift' }];
  T('import from text: the first item named and every mod named, longest names first, each once, in the order of the text; nothing found is said plainly', () => {
    const a = I.parse('My BRATON PRIME build\n\nPrimed Serration  10\nsplit chamber\nSerration\nPrimed Serration\nOverflowing <script>', { items, mods });
    const b = I.parse("Mesa's Waltz and Flow on Mesa", { items, mods });
    return a.ok && a.item.id === '/Lotus/W/BratonPrime' && a.item.kind === 'W' && a.mods.map(m => m.name).join('|') === 'Primed Serration|Split Chamber|Serration'
      && b.ok && b.item.id === '/Lotus/F/Mesa' && b.mods.map(m => m.name).join('|') === "Mesa's Waltz|Flow" && b.mods[1].ids.length === 2
      && /first/.test(I.parse('  ', { items, mods }).error) && /No weapon or Warframe/.test(I.parse('Serration', { items, mods }).error)
      && /No mod/.test(I.parse('Braton', { items, mods }).error) && /too much/.test(I.parse('x'.repeat(I.MAX_TEXT + 1), { items, mods }).error);
  });
  T('import from text: mods go where they fit at the rank given: the aura, the first Exilus mod, eight ordinary slots; what does not fit or finds no room is named', () => {
    const p = I.parse('Mesa: Corrosive Projection, Power Drift, Flow, Serration', { items, mods });
    const slotOf = id => id === '/Lotus/M/Aura' ? 'aura' : id === '/Lotus/M/Exi' ? 'exilus' : id === '/Lotus/M/FlowB' ? 'mod' : null;
    const f = I.toBuild(p, slotOf, () => 10, 'sabc12345', '');
    const many = { ok: true, item: items[0], mods: Array.from({ length: 10 }, (_, i) => ({ name: 'M' + i, ids: ['/Lotus/M/' + i] })) };
    const w = I.toBuild(many, () => 'mod', () => 99, 'sabc12346', ' <b>Mine</b> ');
    return f.kind === 'F' && f.build.frame === '/Lotus/F/Mesa' && f.build.aura.id === '/Lotus/M/Aura' && f.build.exilus.id === '/Lotus/M/Exi' && f.build.mods.length === 8
      && f.build.mods[0].id === '/Lotus/M/FlowB' && f.build.mods[0].rank === 10 && f.build.mods[1] === null && f.placed.length === 3 && f.left.join() === 'Serration' && f.build.name === 'Mesa (from text)'
      && w.kind === 'W' && w.build.weapon === '/Lotus/W/Braton' && w.build.mods.every(Boolean) && w.build.mods[0].rank === 30 && w.left.join() === 'M8,M9' && w.build.name === 'b Mine /b' && w.build.valence.element === '';
  });
  // (s57) Ranks, polarities, arcanes, Archon shards and an exalted weapon.
  T('import from text: a rank after a mod (never above its top), a polarity on its line, arcanes that fit, shards on a Warframe, and the exalted weapon\'s own mods', () => {
    const its = items.concat([{ id: '/Lotus/F/Excalibur', name: 'Excalibur', kind: 'F' }]);
    const ms = mods.concat([{ id: '/Lotus/M/Fury', name: 'Fury' }, { id: '/Lotus/M/Intensify', name: 'Intensify' }]);
    const arcanes = [{ id: '/Lotus/A/Energize', name: 'Arcane Energize' }, { id: '/Lotus/A/Grace', name: 'Arcane Grace' }, { id: '/Lotus/A/Fury', name: 'Primary Merciless' }];
    const exalted = [{ id: '/Lotus/X/ExBlade', name: 'Exalted Blade', frame: 'Excalibur' }, { id: '/Lotus/X/Talons', name: 'Valkyr Talons', frame: 'Valkyr' }];
    const shards = [{ colour: 'Crimson', stat: 'Ability Strength' }, { colour: 'Azure', stat: 'Health Max' }];
    const text = 'Excalibur Prime-ish build\nAura: Madurai Corrosive Projection R3\nIntensify (5)\nNaramon Flow 4/10\nExalted Blade: Fury Rank 2\nArcanes: Arcane Energize, Primary Merciless, Arcane Grace\nTauforged Crimson Archon Shard - Ability Strength\nAzure: Health Max\nValkyr Talons';
    const p = I.parse(text, { items: its, mods: ms, arcanes, exalted, shards });
    const frameMods = new Set(['/Lotus/M/Intensify', '/Lotus/M/FlowA']);
    const slotOf = (id, it) => it.kind === 'X' ? (id === '/Lotus/M/Fury' ? 'mod' : null) : id === '/Lotus/M/Aura' ? 'aura' : frameMods.has(id) ? 'mod' : null;
    const f = I.toBuild(p, slotOf, () => 10, 'f1', '', { arcaneFits: id => id !== '/Lotus/A/Fury', arcaneRank: () => 5 });
    const b = f.build, mod = id => b.mods.find(s => s && s.id === id);
    const w = I.toBuild(I.parse('Braton: Serration R30 Vazarin\nPrimary Merciless', { items, mods, arcanes }), () => 'mod', () => 10, 'w1', '', { arcaneFits: () => true, arcaneRank: () => 5 });
    return p.ok && p.item.id === '/Lotus/F/Excalibur' && p.exalted.length === 1 && p.exalted[0].id === '/Lotus/X/ExBlade' && p.shards.length === 2 && p.shards[0].tauforged && !p.shards[1].tauforged
      && b.aura.rank === 3 && b.polarities.aura === 'AP_ATTACK' && mod('/Lotus/M/Intensify').rank === 5 && mod('/Lotus/M/FlowA').rank === 4 && b.polarities.mods[b.mods.findIndex(s => s && s.id === '/Lotus/M/FlowA')] === 'AP_TACTIC'
      && b.arcanes.map(a => a && a.id).join() === '/Lotus/A/Energize,/Lotus/A/Grace' && b.shards[0].stat === 'Ability Strength' && b.extras.length === 1 && b.extras[0].item === '/Lotus/X/ExBlade' && b.extras[0].mods[0].id === '/Lotus/M/Fury' && b.extras[0].mods[0].rank === 2
      && f.exalted.join() === 'Exalted Blade' && f.arcanes.length === 2 && f.shards === 2
      && w.build.mods[0].rank === 10 && w.build.polarities.mods[0] === 'AP_DEFENSE' && w.build.arcane.id === '/Lotus/A/Fury' && !('shards' in w.build) && !('extras' in w.build);
  });
  T('import from text (wave B): a companion weapon is read again, as a weapon build, from the list the Companion tab keeps apart', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/js/hephaestus.js', false); x.send();
    const src = x.status === 200 || x.status === 0 ? x.responseText : '', fn = (/function forgeTextRead\(idx\) \{[\s\S]*?\n\}/.exec(src) || [''])[0];
    const list = items.concat([{ id: '/Lotus/W/Sentinel/Deconstructor', name: 'Deconstructor', kind: 'W' }]);
    const a = I.parse('Deconstructor: Serration, Split Chamber', { items: list, mods });
    return /idx\.companionWeapons/.test(fn) && a.ok && a.item.id === '/Lotus/W/Sentinel/Deconstructor' && a.item.kind === 'W' && a.mods.length === 2;
  });
})(window.PantheonTest);
