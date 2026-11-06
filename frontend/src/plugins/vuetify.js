import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';

// Keep in step with styles/tokens.css
export default createVuetify({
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
    VAlert: { variant: 'tonal', density: 'comfortable' },
  },
});
