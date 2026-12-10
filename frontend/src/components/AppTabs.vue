<template>
  <!-- One tab style for every page: underline tabs on tablets and computers, a 2-column grid on phones (PhoneTabs) -->
  <PhoneTabs v-if="xs" v-model="model" :items="shown" :label="label" />
  <v-tabs v-else v-model="model" color="primary" density="comfortable" show-arrows class="app-tabs" :aria-label="label">
    <v-tab v-for="it in shown" :key="it.value" :value="it.value" :prepend-icon="it.icon">{{ it.title }}</v-tab>
  </v-tabs>
</template>

<script setup>
import { computed } from 'vue';
import { useDisplay } from 'vuetify';
import PhoneTabs from '@/components/PhoneTabs.vue';

const model = defineModel({ type: [String, Number], default: null });
const props = defineProps({
  items: { type: Array, required: true }, // [{ value, title, icon?, show? }] — show: false leaves a tab out
  label: { type: String, default: '' },
});
const { xs } = useDisplay();
const shown = computed(() => props.items.filter((it) => it.show !== false));
</script>

<style scoped>
.app-tabs {
  padding: 0 var(--sp-2);
}
</style>
