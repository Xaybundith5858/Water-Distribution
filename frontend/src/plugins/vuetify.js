import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { en, th } from 'vuetify/locale';
import { LaoDateAdapter } from './laoDateAdapter';

// Vuetify has no Lao pack: English base with the texts our tables and selects actually show
const lo = {
  ...en,
  noDataText: 'ບໍ່ມີຂໍ້ມູນ',
  loading: 'ກຳລັງໂຫຼດ...',
  close: 'ປິດ',
  open: 'ເປີດ',
  input: { ...en.input, clear: 'ລຶບ {0}', prependAction: '{0}', appendAction: '{0}' },
  dataIterator: { ...en.dataIterator, loadingText: 'ກຳລັງໂຫຼດ...', noResultsText: 'ບໍ່ພົບຂໍ້ມູນ' },
  dataTable: {
    itemsPerPageText: 'ແຖວຕໍ່ໜ້າ:',
    sortBy: 'ລຽງຕາມ',
    ariaLabel: {
      sortDescending: 'ລຽງຈາກຫຼາຍຫານ້ອຍ', sortAscending: 'ລຽງຈາກນ້ອຍຫາຫຼາຍ', sortNone: 'ບໍ່ໄດ້ລຽງ',
      activateNone: 'ກົດເພື່ອຍົກເລີກການລຽງ', activateDescending: 'ກົດເພື່ອລຽງຈາກຫຼາຍຫານ້ອຍ', activateAscending: 'ກົດເພື່ອລຽງຈາກນ້ອຍຫາຫຼາຍ',
      selectRow: 'ເລືອກແຖວ', selectAll: 'ເລືອກທັງໝົດ', selectGroup: 'ເລືອກກຸ່ມ',
    },
  },
  pagination: { ariaLabel: { root: 'ແບ່ງໜ້າ', next: 'ໜ້າຕໍ່ໄປ', previous: 'ໜ້າກ່ອນ', page: 'ໄປໜ້າ {0}', currentPage: 'ໜ້າ {0} (ໜ້ານີ້)', first: 'ໜ້າທຳອິດ', last: 'ໜ້າສຸດທ້າຍ' } },
  dataFooter: { ...en.dataFooter, itemsPerPageText: 'ແຖວຕໍ່ໜ້າ:', itemsPerPageAll: 'ທັງໝົດ', pageText: '{0}-{1} ຈາກ {2}', nextPage: 'ໜ້າຕໍ່ໄປ', prevPage: 'ໜ້າກ່ອນ', firstPage: 'ໜ້າທຳອິດ', lastPage: 'ໜ້າສຸດທ້າຍ' },
};

// Keep in step with styles/tokens.css
export default createVuetify({
  locale: { locale: 'lo', fallback: 'en', messages: { lo, th, en } },
  // Calendar month and weekday names follow the screen language
  date: { adapter: LaoDateAdapter, locale: { lo: 'lo-LA', th: 'th-TH-u-ca-gregory', en: 'en-GB' } },
  theme: {
    defaultTheme: 'plant',
    themes: {
      plant: {
        dark: false,
        colors: {
          primary: '#0b6e85',
          secondary: '#0f1b2d',
          background: '#f4f6f9',
          surface: '#ffffff',
          success: '#15803d',
          warning: '#b45309',
          error: '#c0392b',
          info: '#1d4f91',
        },
      },
    },
  },
  defaults: {
    VBtn: { rounded: 'md', class: 'text-none', elevation: 0 },
    VCard: { rounded: 'lg', elevation: 0, border: true },
    VTextField: { variant: 'outlined', density: 'compact', color: 'primary' },
    VSelect: { variant: 'outlined', density: 'compact', color: 'primary' },
    VTextarea: { variant: 'outlined', density: 'compact', color: 'primary' },
    VAutocomplete: { variant: 'outlined', density: 'compact', color: 'primary' },
    VDataTable: { mobileBreakpoint: 'sm' },
    VDataTableServer: { mobileBreakpoint: 'sm' },
    VAlert: { variant: 'tonal', density: 'comfortable' },
  },
});
