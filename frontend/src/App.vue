<template>
  <v-app>
    <router-view />
    <v-snackbar v-model="notify.show" :color="notify.color" location="top right" :timeout="notify.color === 'error' ? 6000 : 3000">
      {{ notify.text }}
    </v-snackbar>
  </v-app>
</template>

<script setup>
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLocale } from 'vuetify';
import { useNotifyStore } from '@/stores/notify';

const notify = useNotifyStore();

// Keep Vuetify's own texts (table footer, no-data) in the app language
const { locale } = useI18n();
const vuetifyLocale = useLocale();
watch(locale, (l) => { vuetifyLocale.current.value = l; }, { immediate: true });
</script>
