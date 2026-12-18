// Update readiness 3 (2026-12-18): what a coming update is expected to change. Every entry here is made up.
'use strict';

(function (T) {
  const E = window.PantheonExpected;
  const shipped = { items: [
    { id: 's-new-frame', update: 'Update 99', text: 'A new Warframe, Testframe Delta', kind: 'warframe', source: 'Devstream 999', look: 'Testframe Delta', addedAt: 10 },
    { id: 's-rework', update: 'Update 99', text: 'Testframe Alpha rework', kind: 'ability', source: 'Devstream 999', addedAt: 11 }
  ] };
  const mine = { items: [{ id: 'p-1800000000000-abc', update: 'Update 99', text: 'A new kind of mod', kind: 'mod', source: 'news', look: 'Odd', addedAt: 5 }],
    marks: { 's-rework': { state: 'seen', at: 100, build: '2026.12.20.00.00', note: 'in the notes' } } };

  T('expected: both lists as one, open first, the player\'s marks on the maintainer\'s entries', () => {
    const rows = E.merge(shipped, mine);
    return rows.length === 3 && rows[0].id === 'p-1800000000000-abc' && rows[0].by === 'you' && rows[1].id === 's-new-frame' && rows[1].by === 'maintainer' &&
      rows[2].id === 's-rework' && rows[2].state === 'seen' && rows[2].build === '2026.12.20.00.00' && rows[1].state === 'expected';
  });
  T('expected: a name the game data has now is a hint for open entries only (exact, or held by a longer name); never a check-off', () => {
    const rows = E.merge(shipped, mine);
    const hints = E.look(rows, ['Testframe Delta Prime', 'testframe delta', 'Odd Mod']);
    const s = E.summary(rows, hints);
    return hints['s-new-frame'] === 'testframe delta' && !('p-1800000000000-abc' in hints) && !('s-rework' in hints) &&
      s.total === 3 && s.open === 2 && s.seen === 1 && s.found === 1 && /2 expected, 1 seen\. 1 expected entry names something the game data has now/.test(s.line) &&
      rows.every(r => r.id !== 's-new-frame' || r.state === 'expected');
  });
  T('expected: marking, unmarking, adding and removing give new lists and leave the old one as it was', () => {
    const a = E.mark(mine, 's-new-frame', 'not-in', { at: 7, note: 'x'.repeat(250) });
    const b = E.mark(a, 's-new-frame', 'expected');
    const c = E.mark(a, 's-new-frame', 'bogus');
    const d = E.put(mine, { id: 'p-1800000000001-x', text: 'Another', kind: 'other' });
    const e = E.remove(d, 'p-1800000000000-abc');
    return a.marks['s-new-frame'].state === 'not-in' && a.marks['s-new-frame'].note.length === 200 && !('s-new-frame' in mine.marks) &&
      !('s-new-frame' in b.marks) && c.marks['s-new-frame'].state === 'not-in' && d.items.length === 2 && mine.items.length === 1 &&
      e.items.length === 1 && e.items[0].id === 'p-1800000000001-x';
  });
  T('expected: an entry is cleaned as the helper takes it; no text, a long text or a bad link is refused; ids have the helper\'s form', () => {
    const ok = E.clean({ id: 'p-1', text: '  A change\n', kind: 'nope', url: 'https://example.com/x', update: 'U'.repeat(90) });
    return ok.item && ok.item.text === 'A change' && ok.item.kind === 'other' && ok.item.update.length === 60 &&
      E.clean({ text: '' }).problem && E.clean({ text: 'x'.repeat(301) }).problem && /http/.test(E.clean({ text: 'a', url: 'javascript:alert(1)' }).problem) &&
      /^p-\d{10,15}-[a-z0-9]{1,8}$/.test(E.newId(1800000000000, 'AB_c9xyzQQQ')) && E.newId(1800000000000, 'AB_c9xyzQQQ') === 'p-1800000000000-abc9xyzq' &&
      /Nothing written down yet/.test(E.summary([], {}).line);
  });
})(window.PantheonTest);
