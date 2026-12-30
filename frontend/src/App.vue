<template>
  <v-app>
    <!-- the trial site looks exactly like the real one: say so on every page -->
    <v-system-bar v-if="trial" height="28" class="trial-bar">{{ t('app.trial') }}</v-system-bar>
    <v-main v-if="auth.startError" class="start-error">
      <ErrorState :message="apiError(auth.startError)" :on-retry="reload" />
    </v-main>
    <router-view v-else />
    <v-snackbar v-model="notify.show" :color="notify.color" :location="snackTop ? 'top' : 'bottom'" :style="{ '--snack-lift': `${snackLift}px` }" class="app-snack" :timeout="notify.color === 'error' ? 6000 : 3000">
      {{ notify.text }}
    </v-snackbar>
  </v-app>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLocale } from 'vuetify';
import ErrorState from '@/components/ErrorState.vue';
import { useApiError } from '@/composables/useApiError';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';

// The server did not answer when the page opened: nobody is known to be logged in, so no page can show yet
const auth = useAuthStore();
const apiError = useApiError();
const reload = () => window.location.reload();

const notify = useNotifyStore();
// While a dialog is open the message sits just above its Cancel / Save bar when that bar reaches the bottom of the
// screen (phone dialogs are full screen): on the bar it hid the next tap, at the top it covered the field labels
// the message is about. A dialog that ends higher up leaves the screen bottom free, so nothing moves.
const snackLift = ref(0);
const snackTop = ref(false);
// a page button under the toast's spot (e.g. the next stop's Delivered button on a driver's run): show it at the top
// instead, so a repeated tap never lands on the toast or is hidden by it
function buttonUnderToast() {
  const y = window.innerHeight - 40;
  return [0.2, 0.5, 0.8].some((f) => document.elementsFromPoint(window.innerWidth * f, y)
    .some((el) => !el.closest('.app-snack') && el.closest('button, a.v-btn, [role=button]')));
}
watch(() => [notify.show, notify.text], ([show]) => {
  if (!show) return;
  // a dialog that just saved is still fading out when its toast appears: it no longer counts as open
  const cards = [...document.querySelectorAll('.v-overlay--active.v-dialog .v-card')].filter((c) => !c.closest('[class*="-leave-"]'));
  snackTop.value = !cards.length && buttonUnderToast();
  const bar = cards.length ? [...cards[cards.length - 1].querySelectorAll('.v-card-actions')].pop() : null;
  const r = bar?.getBoundingClientRect();
  snackLift.value = r && r.bottom > window.innerHeight - 72 ? Math.max(0, Math.round(window.innerHeight - r.top)) : 0;
}, { flush: 'post' }); // after the DOM update, so a dialog closed in the same tick already carries its leave class

// Keep Vuetify's own texts (table footer, no-data) in the app language
const { locale, t } = useI18n();
const vuetifyLocale = useLocale();
watch(locale, (l) => { vuetifyLocale.current.value = l; }, { immediate: true });

// Built with VITE_TRIAL=1 (docs/DEPLOYMENT.md): a copy of the data, nothing entered here counts
const trial = import.meta.env.VITE_TRIAL === '1';
if (trial) document.title = `[TRIAL] ${document.title}`;
</script>

<style>
.trial-bar.v-system-bar {
  justify-content: center;
  background: #b45309;
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}
/* the login page fills the window by itself: start it under the bar */
.trial-bar ~ .login-page {
  padding-top: 28px;
}
@media print {
  .trial-bar.v-system-bar { display: none; }
}
.start-error {
  width: 100%;
  max-width: 560px;
  margin: 20vh auto 0;
  padding: 0 var(--sp-4);
}
.app-snack .v-snackbar__wrapper {
  margin-bottom: calc(8px + var(--snack-lift, 0px)) !important;
}
</style>
