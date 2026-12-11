import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import vuetify from './plugins/vuetify';
import { i18n } from './i18n';
import { setUnauthorizedHandler } from './api/http';
import { useAuthStore } from './stores/auth';
import { installWholeInput } from './utils/wholeInput';
import { vMobileMore, vCardTable } from './utils/mobileCards';
import { vKeyRows } from './utils/keyRows';
import { installFocusReturn } from './utils/focusReturn';
import './styles/tokens.css';
import './styles/app.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia).use(router).use(vuetify).use(i18n);
app.directive('mobile-more', vMobileMore);
app.directive('card-table', vCardTable);
app.directive('key-rows', vKeyRows);
installFocusReturn();

// Expired session anywhere -> back to login, keeping where the user was
setUnauthorizedHandler(() => {
  useAuthStore(pinia).logout();
  const current = router.currentRoute.value;
  if (current.name !== 'login') router.push({ name: 'login', query: { redirect: current.fullPath } });
});

installWholeInput();

document.documentElement.lang = i18n.global.locale.value;
app.mount('#app');
