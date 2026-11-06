import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { en, th } from 'vuetify/locale';

// Vuetify has no Lao pack: English base with the texts our tables and selects actually show
const lo = {
  ...en,
  noDataText: 'ບໍ່ມີຂໍ້ມູນ',
  loading: 'ກຳລັງໂຫຼດ...',
  close: 'ປິດ',
  open: 'ເປີດ',
  input: { ...en.input, clear: 'ລຶບ {0}' },
  dataIterator: { ...en.dataIterator, loadingText: 'ກຳລັງໂຫຼດ...', noResultsText: 'ບໍ່ພົບຂໍ້ມູນ' },
  dataTable: { ...en.dataTable, itemsPerPageText: 'ແຖວຕໍ່ໜ້າ:' },
  dataFooter: { ...en.dataFooter, itemsPerPageText: 'ແຖວຕໍ່ໜ້າ:', itemsPerPageAll: 'ທັງໝົດ', pageText: '{0}-{1} ຈາກ {2}', nextPage: 'ໜ້າຕໍ່ໄປ', prevPage: 'ໜ້າກ່ອນ', firstPage: 'ໜ້າທຳອິດ', lastPage: 'ໜ້າສຸດທ້າຍ' },
};

// Keep in step with styles/tokens.css
export default createVuetify({
  locale: { locale: 'lo', fallback: 'en', messages: { lo, th, en } },
  theme: {
    defaultTheme: 'plant',
    themes: {
      plant: {
        dark: false,
        colors: {
          primary: '#1d4f91',
          secondary: '#13294b',
          background: '#f5f7fa',
          surface: '#ffffff',
          success: '#1f7a4d',
          warning: '#b7791f',
          error: '#c0392b',
          info: '#1d4f91',
        },
      },
    },
  },
  defaults: {
    VBtn: { rounded: 'md', class: 'text-none', elevation: 0 },
    VCard: { rounded: 'lg', elevation: 0, border: true },
    VTextField: { variant: 'outlined', density: 'comfortable', color: 'primary' },
    VSelect: { variant: 'outlined', density: 'comfortable', color: 'primary' },
    VAutocomplete: { variant: 'outlined', density: 'comfortable', color: 'primary' },
    VDataTable: { mobileBreakpoint: 'sm' },
    VDataTableServer: { mobileBreakpoint: 'sm' },
    VAlert: { variant: 'tonal', density: 'comfortable' },
  },
});
