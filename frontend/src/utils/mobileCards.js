// Phone cards (v-data-table below 600px) list every column as a line, so long rows need a lot of scrolling.
// mobileKeep(headers, keys) keeps the given columns (and the row buttons) on the card and marks the rest
// 'm-more'; they show when the card is tapped (rows that open a detail on tap show everything there).
// The desktop table is unchanged. keys[0] is the card title (moved to the top even when it is not the first
// column); { amount } names a column shown at the title's right (compact-cards tables).
export function mobileKeep(headers, keys, { amount } = {}) {
  const keep = new Set([...keys, 'actions', 'data-table-expand']);
  const first = keys[0];
  return headers.map((h) => {
    let cls = keep.has(h.key) ? (h.key === first ? 'm-keep m-first' : 'm-keep') : 'm-more';
    if (h.key === amount) cls += ' m-amt';
    return { ...h, cellProps: { ...(h.cellProps || {}), class: [h.cellProps?.class, cls].filter(Boolean).join(' ') } };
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

// v-card-table on a plain v-table: below 600px each row becomes a card (styles/app.css .card-table).
// The first cell is the card title; the others show their column name, copied here from the header row.
function labelCells(el) {
  const heads = [...el.querySelectorAll('thead th')].map((th) => th.textContent.trim());
  el.querySelectorAll('tbody tr, tfoot tr').forEach((tr) => {
    let col = 0;
    [...tr.children].forEach((td) => {
      const label = heads[col] || '';
      if (td.dataset.label !== label) td.dataset.label = label;
      col += td.colSpan || 1;
    });
  });
}

export const vCardTable = {
  mounted(el) {
    el.classList.add('card-table');
    labelCells(el);
  },
  updated(el) {
    labelCells(el);
  },
};
