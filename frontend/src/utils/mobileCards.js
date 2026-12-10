// Phone cards (v-data-table below 600px) list every column as a line, so long rows need a lot of scrolling.
// mobileKeep(headers, keys) keeps the given columns (and the row buttons) on the card and marks the rest
// 'm-more'; they show when the card is tapped (rows that open a detail on tap show everything there).
// The desktop table is unchanged.
export function mobileKeep(headers, keys) {
  const keep = new Set([...keys, 'actions', 'data-table-expand']);
  const first = keys[0];
  return headers.map((h) => {
    const cls = keep.has(h.key) ? (h.key === first ? 'm-keep m-first' : 'm-keep') : 'm-more';
    return { ...h, cellProps: { ...(h.cellProps || {}), class: cls } };
  });
}

// v-mobile-more="[showText, hideText]" on a v-data-table: tapping a phone card shows or hides its other lines.
// Taps on buttons, links and inputs inside the card are left alone.
function setLabels(el, value) {
  const [show, hide] = Array.isArray(value) ? value : [];
  el.style.setProperty('--m-more-show', JSON.stringify(show ? `${show} ▾` : ''));
  el.style.setProperty('--m-more-hide', JSON.stringify(hide ? `${hide} ▴` : ''));
}

export const vMobileMore = {
  mounted(el, binding) {
    setLabels(el, binding.value);
    el._mobileMore = (e) => {
      if (e.target.closest('button, a, input, .v-btn, .v-selection-control')) return;
      const tr = e.target.closest('tr.v-data-table__tr--mobile'); // the class Vuetify gives rows only in phone mode
      if (tr && tr.querySelector('.m-more')) tr.classList.toggle('m-open');
    };
    el.addEventListener('click', el._mobileMore);
  },
  updated(el, binding) {
    setLabels(el, binding.value);
  },
  unmounted(el) {
    el.removeEventListener('click', el._mobileMore);
  },
};
