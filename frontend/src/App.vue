<template>
  <v-app>
    <router-view />
    <v-snackbar v-model="notify.show" :color="notify.color" location="bottom" :style="{ '--snack-lift': `${snackLift}px` }" class="app-snack" :timeout="notify.color === 'error' ? 6000 : 3000">
      {{ notify.text }}
    </v-snackbar>
  </v-app>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLocale } from 'vuetify';
import { useNotifyStore } from '@/stores/notify';

const notify = useNotifyStore();
// While a dialog is open the message sits just above its Cancel / Save bar when that bar reaches the bottom of the
// screen (phone dialogs are full screen): on the bar it hid the next tap, at the top it covered the field labels
// the message is about. A dialog that ends higher up leaves the screen bottom free, so nothing moves.
const snackLift = ref(0);
watch(() => [notify.show, notify.text], ([show]) => {
  if (!show) return;
  const cards = document.querySelectorAll('.v-overlay--active.v-dialog .v-card');
  const bar = cards.length ? [...cards[cards.length - 1].querySelectorAll('.v-card-actions')].pop() : null;
  const r = bar?.getBoundingClientRect();
  snackLift.value = r && r.bottom > window.innerHeight - 72 ? Math.max(0, Math.round(window.innerHeight - r.top)) : 0;
});

// Keep Vuetify's own texts (table footer, no-data) in the app language
const { locale } = useI18n();
const vuetifyLocale = useLocale();
watch(locale, (l) => { vuetifyLocale.current.value = l; }, { immediate: true });
</script>

<style>
.app-snack .v-snackbar__wrapper {
  margin-bottom: calc(8px + var(--snack-lift, 0px)) !important;
}
</style>
