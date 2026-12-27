# How a Pantheon page is laid out

The rules every page follows. A change to a page keeps to them; a page that breaks one is a fault.

1. **What the player came for is on top.** Order the parts of a page by how useful they are on an ordinary visit, not by when they were built.
2. **One header.** The page's plain name (the one in the sidebar), its god's name small beside it, one line on what the page answers. Nothing else stands above the tabs except a fault the player must know about.
3. **Tabs right under the header.** What belongs to one tab stands on that tab. A part seen on every tab must be useful on every tab.
4. **Filters stand on the tabs they act on**, above what they change.
5. **Notices are one line** that opens. Lists of doubts, checks and leftovers come after the player's own things.
6. **Housekeeping is last**: where data comes from, file handling, "How we worked it out". All of it folded.
7. **Short facts share a row, lists take a whole one** (`.figure`, `.figure-wide`). No tall narrow column beside empty ones. Two short lists may stand side by side (`.pair`).
8. **One picture per thing.** A chip with a picture of its own is marked `no-names`, so the names in it get no second one.
9. **Plain English names**, the game's own. Never a path, a code name or a raw log line.
10. **An empty page says why it is empty and what to press**, in one or two sentences with the button beside them. A tab with nothing in it is marked `bare`: the page opens on the first tab that has something.
11. **Nothing gets slower.** What stands on a tab is built when the tab opens.

A page made of sections sorted into tabs by their headings (`sectionsToTabs`, and `TAB` in `app/js/kairos.js`) shows a section whose heading is not listed above the tabs, on every one of them. Add the heading when you add the section.
