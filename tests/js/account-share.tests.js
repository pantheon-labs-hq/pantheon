// Tests for sharing an account as files (app/js/engine/account-share.js, plan 50), over a made-up inventory: what is
// ticked goes in, what is not and what points at an account never does, a changed file is refused, and the readable
// file says what was shared in the game's names.
'use strict';

(function (T) {
  const S = window.PantheonAccountShare, A = window.PantheonAccount;
  const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
  const inventory = () => ({
    AccountId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, GuildId: { $oid: 'bbbbbbbbbbbbbbbbbbbbbbbb' }, TradesRemaining: 7, PendingTrades: [{ ItemType: '/Made/Up/Trade' }],
    PlayerLevel: 18, RegularCredits: 1234567, PremiumCredits: 99,
    Suits: [{ ItemId: { $oid: 's1' }, ItemType: '/Made/Up/FrameA', XP: 900000, OwnerId: 'secret' }],
    LongGuns: [{ ItemId: { $oid: 'g1' }, ItemType: '/Made/Up/GunA', XP: 1000 }],
    XPInfo: [{ ItemType: '/Made/Up/FrameA', XP: 900000 }, { ItemType: '/Made/Up/GunA', XP: 1000 }],
    Upgrades: [{ ItemId: { $oid: 'u1' }, ItemType: '/Made/Up/ModA', UpgradeFingerprint: '{"lvl":5}' }],
    RawUpgrades: [{ ItemType: '/Made/Up/ModB', ItemCount: 3 }],
    QuestKeys: [{ ItemType: '/Made/Up/QuestA', Completed: true }, { ItemType: '/Made/Up/QuestB' }],
    Missions: [{ Tag: 'SolNode1', Completes: 2 }, { Tag: 'SolNode2', Completes: 0 }],
    Affiliations: [{ Tag: 'NewLokaSyndicate', Standing: 5000, Title: 2 }], SupportedSyndicate: 'NewLokaSyndicate',
    MiscItems: [{ ItemType: '/Made/Up/ResA', ItemCount: 40 }]
  });

  T('share (plan 50): the import file holds the in-game name and only the parts ticked; ids of the account, clan and trades never go in', () => {
    const f = S.exportAccount(inventory(), ['arsenal', 'quests', 'nope'], 'Kestrel#123\uE000 ', NOW, '2026.12.17/abc');
    const text = JSON.stringify(f);
    return f.format === 'PANACCT1' && f.name === 'Kestrel#123' && f.madeAt === NOW && f.picks.join() === 'arsenal,quests'
      && Object.keys(f.data).sort().join() === 'LongGuns,Missions,PlayerLevel,QuestKeys,Suits,XPInfo'
      && !/AccountId|GuildId|TradesRemaining|PendingTrades|OwnerId|secret|RegularCredits|Upgrades|Affiliations|MiscItems/.test(text)
      && f.data.Suits[0].ItemType === '/Made/Up/FrameA' && /^[0-9a-f]{8}$/.test(f.sum);
  });

  T('share (plan 50): a file is read back as written; a changed, cut or strange file is refused, and fields its picks do not name are dropped', () => {
    const text = S.exportText(inventory(), ['arsenal', 'standing', 'credits'], 'Kestrel#123', NOW, 'v1');
    const back = S.readAccountFile(text);
    const changed = text.replace('"PlayerLevel":18', '"PlayerLevel":30'), cut = text.slice(0, text.length - 20);
    // A file whose data holds a field of a part it does not name (sum made right): the field is dropped.
    const sneaky = JSON.parse(text); sneaky.data.MiscItems = [{ ItemType: '/Made/Up/ResA', ItemCount: 1 }]; sneaky.data.AccountId = 'x';
    sneaky.sum = S.sum(JSON.stringify({ format: sneaky.format, name: sneaky.name, madeAt: sneaky.madeAt, game: sneaky.game, picks: sneaky.picks, data: sneaky.data }));
    const s2 = S.readAccountFile(JSON.stringify(sneaky));
    return back.ok && back.file.name === 'Kestrel#123' && back.file.picks.join() === 'arsenal,standing,credits' && back.file.data.PlayerLevel === 18 && back.file.data.RegularCredits === 1234567
      && back.file.data.Affiliations[0].Title === 2 && !S.readAccountFile(changed).ok && /changed or cut/.test(S.readAccountFile(changed).error)
      && !S.readAccountFile(cut).ok && !S.readAccountFile('').ok && !S.readAccountFile('{"format":"OTHER"}').ok && !S.readAccountFile('not json').ok
      && s2.ok && !('MiscItems' in s2.file.data) && !('AccountId' in s2.file.data);
  });

  T('share (plan 50): the readable file lists what was shared in plain words, with the in-game name, and nothing that was not', () => {
    const r = S.readAccountFile(S.exportText(inventory(), ['arsenal', 'quests', 'standing', 'credits'], 'Kestrel#123', NOW, '2026.12.17/abc')).file;
    const acc = A.buildAccount(r.data, [], {});
    const text = S.readableAccount(acc, { name: r.name, madeAt: r.madeAt, game: r.game, picks: r.picks, quests: { total: 2, done: 1, list: [{ name: 'Quest A', state: 'done' }, { name: 'Quest B', state: 'started' }] } });
    return /^Pantheon account: Kestrel#123\r\n/.test(text) && /Made 2026-12-17, game version 2026\.12\.17/.test(text) && /Mastery Rank: 18/.test(text)
      && /Shared: Arsenal and mastery, Quests and star chart, Standing and syndicates, Credits and platinum/.test(text)
      && /Quests done: 1 of 2/.test(text) && /Star chart missions completed: 1/.test(text) && /Pledged to: New Loka/.test(text) && /Credits: 1,234,567/.test(text)
      && !/Mods and arcanes \(|Resources \(|\/Lotus\//.test(text);
  });

  T('share (plan 50): the preview counts and the file name come from the parts ticked and the name', () => {
    const c = S.counts(inventory(), ['arsenal', 'mods', 'quests']);
    return c.join(', ') === '2 items, 4 mod and arcane copies, 2 quests' && S.fileStem('Kestrel#123') === 'Kestrel#123-pantheon' && S.fileStem('  ') === 'account-pantheon'
      && S.fileStem('A b/c') === 'A-b-c-pantheon' && S.PICKS.filter(p => p.on).map(p => p.id).join() === 'arsenal,mods,quests,standing';
  });
  T('share (plan 51): a file may carry a span\'s stats (totals and names only), checked again when read; a file without them keeps its sum; the readable file lists them', () => {
    const stats = { span: 'month', label: 'December 2026', figures: [{ key: 'hours', label: 'Hours in missions', text: '12' }, { key: 'evil', label: 'x', text: 'y' }], frames: ['Frame A'], weapons: [], types: [{ type: 'MT_SURVIVAL', count: 3 }], bestDay: '2026-12-15' };
    const f = S.exportAccount(inventory(), ['arsenal'], 'Kestrel#123', NOW, 'v1', stats), back = S.readAccountFile(JSON.stringify(f));
    const plain = S.readAccountFile(S.exportText(inventory(), ['arsenal'], 'Kestrel#123', NOW, 'v1'));
    const changed = JSON.stringify(f).replace('"text":"12"', '"text":"99"');
    const text = S.readableAccount(A.buildAccount(back.file.data, [], {}), { name: 'K', madeAt: NOW, picks: ['arsenal'], stats: back.file.stats, typeLabel: t => (t === 'MT_SURVIVAL' ? 'Survival' : t) });
    return back.ok && back.file.stats.label === 'December 2026' && back.file.stats.figures.length === 1 && !('bestDay' in back.file.stats) && !('bestDay' in f.stats)
      && plain.ok && plain.file.stats === null && !S.readAccountFile(changed).ok && /Stats: December 2026/.test(text) && /Hours in missions +12/.test(text) && /Mission types: Survival \(3\)/.test(text);
  });
  T('share (social step 1): each pick exported alone, then joined, equals the whole file read back; the never-list stays out of every part', () => {
    const all = S.PICKS.map(p => p.id), whole = S.readAccountFile(S.exportText(inventory(), all, 'Kestrel#123', NOW, 'v1')).file;
    const parts = all.map(id => S.exportPart(inventory(), id, 'Kestrel#123', NOW, 'v1')), joined = S.joinParts(parts);
    const text = JSON.stringify(parts);
    return joined.ok && Object.keys(whole.data).every(k => JSON.stringify(joined.file.data[k]) === JSON.stringify(whole.data[k])) && Object.keys(joined.file.data).length === Object.keys(whole.data).length
      && joined.file.picks.join() === all.join() && joined.file.name === 'Kestrel#123' && !/AccountId|GuildId|TradesRemaining|PendingTrades|OwnerId|secret/.test(text);
  });

  T('share (social step 1): a part keeps only its own pick\'s fields; an unknown pick is refused; the newest part of a pick wins', () => {
    const sneaky = Object.assign(S.exportPart(inventory(), 'quests', 'K', NOW, 'v1'), {}); sneaky.data.MiscItems = [{ ItemType: '/x', ItemCount: 1 }]; sneaky.data.AccountId = 'x';
    const r = S.readPart(sneaky), older = S.exportPart(inventory(), 'arsenal', 'K', NOW - 5, 'v0'), newer = S.exportPart(Object.assign(inventory(), { PlayerLevel: 20 }), 'arsenal', 'K', NOW, 'v1');
    const j = S.joinParts([newer, older]);
    return r && !('MiscItems' in r.data) && !('AccountId' in r.data) && S.exportPart(inventory(), 'nope', 'K', NOW, '') === null && S.readPart({ pick: 'nope' }) === null
      && j.ok && j.file.data.PlayerLevel === 20 && !S.joinParts([]).ok;
  });
})(window.PantheonTest);
