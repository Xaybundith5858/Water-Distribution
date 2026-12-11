// When a dialog or menu closes, the browser drops focus on <body> and a keyboard user loses their place.
// This puts focus back on the last control outside the overlay (normally the button that opened it).
export function installFocusReturn() {
  let lastOutside = null;
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest?.('.v-overlay')) lastOutside = e.target;
  });
  document.addEventListener('focusout', (e) => {
    if (!e.target.closest?.('.v-overlay') || e.relatedTarget) return;
    // after the overlay has gone: only when nothing else took the focus and the opener is still on the page
    setTimeout(() => {
      if (document.activeElement === document.body && lastOutside?.isConnected && !document.querySelector('.v-overlay--active')) {
        lastOutside.focus({ preventScroll: true });
      }
    }, 60);
  });
}
