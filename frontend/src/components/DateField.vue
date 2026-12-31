<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom start" :disabled="$attrs.disabled || $attrs.readonly">
    <template #activator="{ props: menuProps }">
      <v-text-field
        v-bind="{ ...$attrs, ...menuProps }"
        :model-value="shown"
        :label="label"
        :placeholder="type === 'datetime' ? 'DD/MM/YYYY HH:MM' : 'DD/MM/YYYY'"
        :append-inner-icon="ICON.calendar"
        :error-messages="problem || $attrs['error-messages']"
        :messages="oldText"
        :class="{ 'old-date': oldText }"
        inputmode="numeric"
        autocomplete="off"
        @update:model-value="draft = $event"
        @blur="commit"
        @keydown.enter="commit"
      />
    </template>
    <v-card class="date-pop">
      <v-date-picker
        :model-value="pickerValue"
        :min="min || undefined"
        :max="max || undefined"
        first-day-of-week="1"
        hide-header
        show-adjacent-months
        color="primary"
        @update:model-value="pick"
      />
      <div v-if="type === 'datetime'" class="time-row">
        <v-text-field :model-value="timePart" type="time" :label="t('common.time')" density="compact" hide-details @update:model-value="setTime" />
        <v-btn color="primary" variant="flat" @click="open = false">{{ t('common.done') }}</v-btn>
      </div>
    </v-card>
  </v-menu>
</template>

<script setup>
// Date (YYYY-MM-DD) or date-time (YYYY-MM-DDTHH:mm) field shown as DD/MM/YYYY, the order the shop writes.
// Type it or pick it; the value sent to the API keeps the ISO form the native inputs gave before.
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ICON } from '@/utils/icons';
import { daysBack, OLD_DAYS } from '@/composables/useRisks';
import { qty } from '@/utils/format';

defineOptions({ inheritAttrs: false });
const model = defineModel({ type: String, default: '' });
const props = defineProps({
  label: { type: String, default: '' },
  type: { type: String, default: 'date' }, // date | datetime
  min: { type: String, default: '' },
  max: { type: String, default: '' },
  warnOld: { type: Boolean, default: false }, // entry forms: say so when the day is far back (often a wrong year)
});
const { t } = useI18n();
const open = ref(false);
const draft = ref(null);
const problem = ref('');

const datePart = computed(() => (model.value || '').slice(0, 10));
const timePart = computed(() => (model.value || '').slice(11, 16) || '00:00');
const oldText = computed(() => (props.warnOld && datePart.value && daysBack(datePart.value) > OLD_DAYS ? t('risk.oldShort', { n: qty(daysBack(datePart.value)) }) : undefined));
const show = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return props.type === 'datetime' ? `${d}/${m}/${y} ${iso.slice(11, 16)}` : `${d}/${m}/${y}`;
};
const shown = computed(() => (draft.value ?? show(model.value)));
const pickerValue = computed(() => (datePart.value ? new Date(`${datePart.value}T00:00:00`) : null));

const pad = (n) => String(n).padStart(2, '0');
function setValue(date, time) {
  problem.value = '';
  draft.value = null;
  model.value = props.type === 'datetime' ? `${date}T${time}` : date;
}
function pick(d) {
  if (!d) return;
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  setValue(day, timePart.value);
  if (props.type !== 'datetime') open.value = false;
}
function setTime(v) {
  if (/^\d{2}:\d{2}$/.test(v || '') && datePart.value) setValue(datePart.value, v);
}

// Typed text: D/M/YYYY (also with - or .), and HH:MM after it for date-time
function commit() {
  if (draft.value == null) return;
  const s = draft.value.trim();
  if (!s) {
    problem.value = '';
    draft.value = null;
    model.value = '';
    return;
  }
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  const day = m && `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  const real = m && new Date(`${day}T00:00:00`);
  if (!m || Number.isNaN(real.getTime()) || real.getDate() !== Number(m[1]) || real.getMonth() + 1 !== Number(m[2])) {
    problem.value = t('common.badDate');
    return;
  }
  if ((props.min && day < props.min) || (props.max && day > props.max)) {
    problem.value = t('common.dateOutOfRange', { min: show(props.min) || '…', max: show(props.max) || '…' });
    return;
  }
  const time = m[4] != null ? `${pad(m[4])}:${m[5]}` : timePart.value;
  setValue(day, time);
}
</script>

<style scoped>
.old-date :deep(.v-messages) {
  color: var(--c-warning);
  opacity: 1;
}
.date-pop {
  overflow: hidden;
}
.time-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: 0 var(--sp-4) var(--sp-4);
}
</style>
