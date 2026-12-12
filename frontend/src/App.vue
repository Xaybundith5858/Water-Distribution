<template>
  <v-app>
    <router-view />
    <v-snackbar v-model="notify.show" :color="notify.color" :location="snackAt" :timeout="notify.color === 'error' ? 6000 : 3000">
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
// A message shown while a dialog is open goes to the top: at the bottom it sat on the dialog's Cancel / Save bar
// (phone dialogs are full screen), exactly where the next tap goes
const snackAt = ref('bottom');
watch(() => [notify.show, notify.text], ([show]) => {
  if (show) snackAt.value = document.querySelector('.v-overlay--active.v-dialog') ? 'top' : 'bottom';
});

// Keep Vuetify's own texts (table footer, no-data) in the app language
const { locale } = useI18n();
const vuetifyLocale = useLocale();
watch(locale, (l) => { vuetifyLocale.current.value = l; }, { immediate: true });
</script>
