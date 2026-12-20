// Slot polarity cases both sides check (2026-12-19): the page (app/js/engine/loadout.js cleanPol and POLARITIES,
// app/js/engine/overframe.js POLARITY, tests/js/loadout.tests.js) and the helper (helper/Pantheon.Builds.psm1
// ConvertTo-PantheonPolarity; tools/Test-Pantheon.ps1 reads the JSON after the "=" below). kept: the polarities a mod
// slot can have (Omni is AP_ANY). cases: [what is sent, what is kept]; AP_UNIVERSAL is the game's "no polarity",
// AP_FUSION the retired Koneksi no slot has, both kept as none, like any unknown name, for that slot alone.
// overframe: Overframe's polarity numbers 0-9 as read. Made-up values only.
window.PantheonPolarityCases = {"kept":["AP_ATTACK","AP_DEFENSE","AP_TACTIC","AP_POWER","AP_WARD","AP_PRECEPT","AP_UMBRA","AP_ANY"],"cases":[["AP_ATTACK","AP_ATTACK"],["AP_DEFENSE","AP_DEFENSE"],["AP_TACTIC","AP_TACTIC"],["AP_POWER","AP_POWER"],["AP_WARD","AP_WARD"],["AP_PRECEPT","AP_PRECEPT"],["AP_UMBRA","AP_UMBRA"],["AP_ANY","AP_ANY"],["",""],[null,""],[5,""],["AP_UNIVERSAL",""],["AP_FUSION",""],["AP_NOPE",""],["madurai",""],["ap_tactic","AP_TACTIC"],[" AP_ANY ","AP_ANY"],["AP_ATTACK\"",""]],"overframe":["","AP_ATTACK","AP_DEFENSE","AP_TACTIC","AP_POWER","AP_PRECEPT","","AP_WARD","AP_UMBRA","AP_ANY"]};
