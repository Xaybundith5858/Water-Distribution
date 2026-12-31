<template>
  <!-- Selling at the customer's door: one tap saves their house on the map, apart from the bill itself -->
  <div class="sale-pin">
    <v-icon :icon="has ? 'mdi-map-marker-check' : 'mdi-map-marker-off-outline'" size="20" :color="has ? 'primary' : undefined" />
    <span class="pin-text" :class="{ 'text-muted': !has }">{{ has ? t('gps.onMap') : t('gps.none') }}</span>
    <v-btn v-if="has && !asking" :href="routeLink(spot.lat, spot.lng)" target="_blank" rel="noopener" variant="tonal" color="primary" :prepend-icon="ICON.navigate">{{ t('delivery.navigate') }}</v-btn>
    <v-btn v-if="asking" variant="text" @click="asking = false">{{ t('common.cancel') }}</v-btn>
    <v-btn :variant="asking ? 'flat' : has ? 'text' : 'tonal'" color="primary" :loading="finding" prepend-icon="mdi-crosshairs-gps" @click="tap">
      {{ asking ? t('gps.repinHere') : has ? t('gps.repin') : t('gps.pinHere') }}
      <template #loader><v-progress-circular indeterminate size="18" width="2" class="mr-2" />{{ t('gps.finding') }}</template>
    </v-btn>
    <p v-if="error" class="pin-msg text-error" role="alert">{{ error }}</p>
    <p v-else-if="weak" class="pin-msg text-warning">{{ t('gps.weak', { n: weak }) }}</p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { hereNow, routeLink, WEAK_M } from '@/utils/geo';
import { ICON } from '@/utils/icons';

const props = defineProps({ customer: { type: Object, required: true } });
const { t } = useI18n();
const notify = useNotifyStore();
const toMessage = useApiError();

const finding = ref(false);
const asking = ref(false); // a house that has a pin is replaced only on a second tap
const error = ref('');
const weak = ref(0);
const saved = ref(null); // shown at once, before the customer list has loaded again
const spot = computed(() => saved.value || props.customer); // the new pin at once, not the old one still in the list
const has = computed(() => spot.value.lat != null && spot.value.lng != null);

watch(() => props.customer.id, () => {
  asking.value = false;
  error.value = '';
  weak.value = 0;
  saved.value = null;
});

function tap() {
  if (has.value && !asking.value) asking.value = true;
  else pin();
}

async function pin() {
  const { id, name } = props.customer; // finding the spot takes seconds: the pin stays with who it was tapped for
  asking.value = false;
  error.value = '';
  weak.value = 0;
  finding.value = true;
  try {
    const here = await hereNow();
    await api(`/master/customers/${id}`, { method: 'PATCH', body: { lat: here.lat, lng: here.lng } });
    notify.success(t('gps.pinned', { name, n: here.accuracy }));
    if (props.customer.id !== id) return;
    saved.value = here;
    if (here.accuracy > WEAK_M) weak.value = here.accuracy;
  } catch (err) {
    const msg = err.code && !err.status ? t(`gps.err.${err.code}`) : toMessage(err);
    if (props.customer.id === id) error.value = msg;
    else notify.error(`${name}: ${msg}`);
  } finally {
    finding.value = false;
  }
}
</script>

<style scoped>
.sale-pin {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin-bottom: var(--sp-4);
}
.pin-text {
  margin-right: auto;
}
.pin-msg {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--fs-sm);
}
@media (max-width: 600px) {
  .sale-pin > .v-btn {
    min-height: 44px;
  }
}
</style>
