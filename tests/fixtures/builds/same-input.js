// Made-up builds read by both the engine test (tests/js/build-schema.tests.js, PantheonBuildSchema.clean) and the
// suite's helper check (ConvertTo-PantheonBuild in helper/Pantheon.Builds.psm1): the same input through both. `good`
// must come out of both with the same mods, slots, polarities, Valence and riven; `bad` breaks the schema's limits
// (a rank of 40, nine mods, Overframe's Fusion polarity, Puncture as a Valence element): the page brings it into
// range, the helper refuses it.
window.PantheonBuildCases = {
  good: { id: 'samebuild01', name: 'Made-up rifle build', weapon: '/Lotus/Weapons/Tenno/Rifle/MadeUpRifle',
    mods: [{ id: '/Lotus/Upgrades/Mods/Rifle/MadeUpModA', rank: 10 }, null, { id: '/Lotus/Upgrades/Mods/Rifle/MadeUpModB', rank: 3 }, null, null, null, null, { id: '/Lotus/Upgrades/Mods/Rifle/MadeUpModC', rank: 5 }],
    exilus: { id: '/Lotus/Upgrades/Mods/Rifle/MadeUpExilus', rank: 2 }, arcane: { id: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/MadeUpArcane', rank: 5 }, stance: null,
    valence: { element: 'Heat', percent: 40 },
    polarities: { mods: ['AP_ATTACK', '', 'AP_TACTIC', '', '', '', '', 'AP_UMBRA'], exilus: 'AP_TACTIC', stance: '' },
    riven: { rank: 8, polarity: 'AP_POWER', stats: [{ tag: 'Damage', value: 120.5, curse: false, roll: 0.5 }, { tag: 'Zoom', value: -30, curse: true, roll: null }] } },
  bad: { id: 'samebuild02', name: 'Made-up <bad> build', weapon: '/Lotus/Weapons/Tenno/Rifle/MadeUpRifle',
    mods: [{ id: '/Lotus/Upgrades/Mods/Rifle/MadeUpModA', rank: 40 }, null, null, null, null, null, null, null, { id: '/Lotus/Upgrades/Mods/Rifle/MadeUpModD', rank: 1 }],
    valence: { element: 'Puncture', percent: 50 },
    polarities: { mods: ['AP_FUSION'], exilus: '', stance: '' } }
};
