<template>
  <!-- One tap at the door fills the house's map pin; typing numbers is the fallback, folded away -->
  <div class="gps-pin">
    <div class="gps-row">
      <v-btn color="primary" variant="tonal" :prepend-icon="has ? 'mdi-crosshairs-gps' : 'mdi-map-marker-plus-outline'" :loading="finding" class="gps-btn" @click="pin">
        {{ has ? t('gps.repinHere') : t('gps.pinHere') }}
        <template #loader><v-progress-circular indeterminate size="18" width="2" class="mr-2" />{{ t('gps.finding') }}</template>
      </v-btn>
      <div v-if="has" class="gps-now">
        <v-icon icon="mdi-map-marker" color="primary" size="18" />
        <a :href="mapLink(lat, lng)" target="_blank" rel="noopener" class="num">{{ Number(lat).toFixed(5) }}, {{ Number(lng).toFixed(5) }}</a>
        <span v-if="accuracy != null" class="text-muted">· ±{{ accuracy }} {{ t('gps.m') }}</span>
        <v-btn variant="text" size="small" class="gps-clear" @click="set(null, null)">{{ t('gps.clear') }}</v-btn>
      </div>
      <span v-else class="text-muted gps-now">{{ t('gps.none') }}</span>
    </div>
    <p v-if="error" class="gps-msg text-error">{{ error }}</p>
    <p v-else-if="accuracy != null && accuracy > WEAK_M" class="gps-msg text-warning">{{ t('gps.weak', { n: accuracy }) }}</p>
    <p v-if="!manual && (latError.length || lngError.length)" class="gps-msg text-error">{{ [...latError, ...lngError][0] }}</p>

    <button type="button" class="gps-manual-toggle" @click="manual = !manual">
      <v-icon :icon="manual ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="16" />{{ t('gps.manual') }}
    </button>
    <div v-if="manual" class="grid-2 mt-2">
      <v-text-field :model-value="lat" :label="t('customers.lat')" :hint="t('customers.locationHint')" persistent-hint inputmode="decimal" :error-messages="latError" @update:model-value="typed('lat', $event)" />
      <v-text-field :model-value="lng" :label="t('customers.lng')" inputmode="decimal" :error-messages="lngError" @update:model-value="typed('lng', $event)" />
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { hereNow, mapLink, WEAK_M } from '@/utils/geo';

const props = defineProps({
  lat: { type: [String, Number], default: null },
  lng: { type: [String, Number], default: null },
  latError: { type: Array, default: () => [] },
  lngError: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:lat', 'update:lng']);
const { t } = useI18n();

const finding = ref(false);
const error = ref('');
const accuracy = ref(null);
const manual = ref(false);
const has = computed(() => props.lat !== null && props.lat !== '' && props.lng !== null && props.lng !== '');

function set(lat, lng) {
  emit('update:lat', lat);
  emit('update:lng', lng);
  if (lat === null) accuracy.value = null;
}

async function pin() {
  error.value = '';
  finding.value = true;
  try {
    const here = await hereNow();
    accuracy.value = here.accuracy;
    set(here.lat, here.lng);
  } catch (e) {
    error.value = t(`gps.err.${e.code || 'UNAVAILABLE'}`);
  } finally {
    finding.value = false;
  }
}

// "18.0123, 102.6543" pasted from Google Maps into either box fills both
function typed(key, value) {
  const parts = String(value ?? '').split(',').map((s) => s.trim());
  accuracy.value = null;
  if (parts.length === 2 && parts[0] && parts[1]) return set(parts[0], parts[1]);
  emit(`update:${key}`, value);
}
</script>

<style scoped>
.gps-pin {
  padding: var(--sp-3);
  border: 1px solid var(--c-border);
  border-radius: var(--r-sm);
  background: var(--c-surface-2);
  margin-bottom: var(--sp-3);
}
.gps-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
}
.gps-btn {
  min-height: 44px;
}
.gps-now {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-1);
  flex-wrap: wrap;
}
.gps-msg {
  margin: var(--sp-2) 0 0;
  font-size: var(--fs-sm);
}
.gps-manual-toggle {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-top: var(--sp-2);
  min-height: 32px;
  color: var(--c-text-muted);
  font-size: var(--fs-sm);
  background: none;
  border: 0;
  cursor: pointer;
}
@media (max-width: 600px) {
  .gps-btn {
    flex: 1 1 100%;
  }
}
</style>
