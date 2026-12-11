// When a dialog or menu closes, the browser drops focus on <body> and a keyboard user loses their place.
// This puts focus back on the last control outside the overlay (normally the button that opened it), or on the
// page's main area when that control is gone (a list row redrawn after the save).
// the saved toast and tooltips are overlays too, but they never hold the focus
const OPEN = '.v-overlay--active:not(.v-snackbar):not(.v-tooltip)';
export function installFocusReturn() {
  let lastOutside = null;
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest?.('.v-overlay')) lastOutside = e.target;
  });
  function restore() {
    if (document.activeElement !== document.body || document.querySelector(OPEN)) return;
    if (lastOutside?.isConnected) lastOutside.focus({ preventScroll: true });
    else document.getElementById('main-content')?.focus({ preventScroll: true });
  }
  // Esc / close button: focus leaves the overlay with nowhere to go
  document.addEventListener('focusout', (e) => {
    if (!e.target.closest?.('.v-overlay') || e.relatedTarget) return;
    setTimeout(restore, 60);
  });
  // Save: the focused button is removed with the dialog, and Chrome sends no focusout for a removed element.
  // Checked again once the close transition is over (the save may also wait for the server).
  const later = (e) => {
    if (!e.target.closest?.('.v-overlay')) return;
    for (const ms of [350, 900, 2000]) setTimeout(restore, ms);
  };
  document.addEventListener('click', later, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') later(e); }, true);
}
