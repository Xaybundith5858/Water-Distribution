// Keyboard for hand-made tab lists (role="tablist"): ← → ↑ ↓ move to the next or previous tab, Home / End to
// the first or last, and the tab opens as it gets focus. Only the open tab sits in the Tab order
// (tabindex 0, the others -1), as screen-reader users expect from a tab list.
export function onTabKeys(e) {
  const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')];
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const n = tabs.length;
  const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1 + n, ArrowUp: i - 1 + n, Home: 0, End: n - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  const to = tabs[next % n];
  to.focus();
  to.click();
}
