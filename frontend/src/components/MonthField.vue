<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom start">
    <template #activator="{ props: menuProps }">
      <v-text-field v-bind="{ ...$attrs, ...menuProps }" :model-value="shown" :label="label" readonly :append-inner-icon="ICON.calendar" class="month-field" />
    </template>
    <v-card class="month-pop">
      <div class="year-row">
        <v-btn icon="mdi-chevron-left" variant="text" size="small" :aria-label="String(year - 1)" @click="year -= 1" />
        <span class="year num">{{ year }}</span>
        <v-btn icon="mdi-chevron-right" variant="text" size="small" :aria-label="String(year + 1)" :disabled="!!max && year >= Number(max.slice(0, 4))" @click="year += 1" />
      </div>
      <div class="months">
        <v-btn v-for="(name, i) in names" :key="i" :variant="isOn(i) ? 'flat' : 'text'" :color="isOn(i) ? 'primary' : undefined" size="small" :disabled="isOff(i)" @click="choose(i)">{{ name }}</v-btn>
      </div>
    </v-card>
  </v-menu>
</template>

<script setup>
// Month (YYYY-MM) shown by name, e.g. ພະຈິກ 2026, picked from a 12-month grid
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ICON } from '@/utils/icons';

defineOptions({ inheritAttrs: false });
const model = defineModel({ type: String, default: '' });
const props = defineProps({ label: { type: String, default: '' }, max: { type: String, default: '' }, min: { type: String, default: '' } });
const { locale } = useI18n();
const open = ref(false);
const year = ref(Number((model.value || '').slice(0, 4)) || new Date().getFullYear());
watch(open, (o) => { if (o && model.value) year.value = Number(model.value.slice(0, 4)); });

const key = (i) => `${year.value}-${String(i + 1).padStart(2, '0')}`;
const names = computed(() => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(locale.value, { month: 'short' }).format(new Date(2026, i, 1))));
const shown = computed(() => {
  if (!model.value) return '';
  const [y, m] = model.value.split('-').map(Number);
  return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
});
const isOn = (i) => model.value === key(i);
const isOff = (i) => (props.max && key(i) > props.max) || (props.min && key(i) < props.min);
function choose(i) {
  model.value = key(i);
  open.value = false;
}
</script>

<style scoped>
.month-field :deep(input) {
  cursor: pointer;
}
.month-pop {
  width: 280px;
  padding: var(--sp-2) var(--sp-3) var(--sp-3);
}
.year-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.year {
  font-weight: 600;
  color: var(--c-navy);
}
.months {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--sp-1);
  margin-top: var(--sp-2);
}
</style>
