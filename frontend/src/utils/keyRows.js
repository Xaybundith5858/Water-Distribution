// v-key-rows on a v-data-table whose rows open something on click: every data row can be reached with Tab
// and opened with Enter or Space, the same as a click (a mouse-only row hid the details from keyboard users).
const isDataRow = (tr) => !tr.querySelector('td[colspan]'); // the no-data and loading rows span every column

function mark(el) {
  el.querySelectorAll('tbody tr').forEach((tr) => {
    if (isDataRow(tr)) tr.tabIndex = 0;
    else tr.removeAttribute('tabindex');
  });
}

function onKey(e) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const tr = e.target;
  if (tr.tagName !== 'TR' || !isDataRow(tr)) return; // a button inside the row keeps its own Enter
  e.preventDefault();
  tr.click();
}

export const vKeyRows = {
  mounted(el) {
    mark(el);
    el.addEventListener('keydown', onKey);
    el._keyRows = new MutationObserver(() => mark(el));
    el._keyRows.observe(el, { childList: true, subtree: true });
  },
  unmounted(el) {
    el.removeEventListener('keydown', onKey);
    el._keyRows?.disconnect();
  },
};
