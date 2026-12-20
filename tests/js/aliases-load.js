// The engine tests read Pantheon's alias list (app/data/aliases.json: public game names with their sources, no
// player's data) as the page does, so the engine files that name things through PantheonCodex see the same names.
// A test that sets its own table puts this one back with PantheonTestAliases().
'use strict';
window.PantheonTestAliases = function () {
  try {
    const x = new XMLHttpRequest();
    x.open('GET', '../../app/data/aliases.json', false);
    x.send(null);
    return window.PantheonCodex.setAliases(JSON.parse(x.responseText || 'null'));
  } catch (e) { window.PantheonAliasLoadError = String((e && e.message) || e); return 0; }
};
window.PantheonTestAliases();
