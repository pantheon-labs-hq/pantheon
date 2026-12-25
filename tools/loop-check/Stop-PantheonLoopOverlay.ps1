# (2026-12-23) Read into the helper module's scope by the loop check's child only (Invoke-PantheonLoopTicks.ps1): the
# overlay's start, refused, so the check never shows a form over the screen. The step that asked for it fails, and the
# check with it.
function script:Start-PantheonOverlay {
    throw 'the loop check never shows an overlay form (an overlay was asked for without a game window)'
}
