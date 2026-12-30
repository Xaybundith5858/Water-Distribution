<template>
  <!-- The investors' split of one month (owner, 2026-12-30): collected - tank deposits - expenses, by their percentages -->
  <v-card class="sheet split">
    <h2>{{ t('split.title') }}</h2>
    <ErrorState v-if="error" :message="error" @retry="load" />
    <v-skeleton-loader v-else-if="!data" type="list-item-two-line@2" />
    <template v-else>
      <div class="line"><span>{{ t('split.collected') }}<small>{{ t('split.collectedSub') }}</small></span><b class="num">{{ kip(data.collected) }}</b></div>
      <div v-if="data.deposits" class="line"><span>− {{ t('split.deposits') }}<small>{{ t('split.depositsSub') }}</small></span><b class="num">{{ kip(data.deposits) }}</b></div>
      <div class="line"><span>− {{ t('month.spent') }}</span><b class="num">{{ kip(data.expenses) }}</b></div>
      <div class="line result" :class="{ loss: data.available < 0 }"><span>= {{ t(data.available < 0 ? 'split.short' : 'split.available') }}</span><b class="num">{{ kip(data.available) }} <small>{{ t('common.kip') }}</small></b></div>
      <template v-if="data.split">
        <div class="line"><span>{{ t('split.done') }}</span><b class="num">{{ kip(data.split) }}</b></div>
        <div class="line"><span>{{ t(data.left < 0 ? 'split.overdone' : 'split.left') }}</span><b class="num" :class="{ bad: data.left < 0 }">{{ kip(Math.abs(data.left)) }}</b></div>
      </template>
      <p v-if="data.left < 0 && data.split" class="text-muted note">{{ t('split.overdoneSub') }}</p>

      <div v-if="data.partners.length" class="who">
        <div v-for="p in data.partners" :key="p.id" class="line part"><span>{{ p.name }} · {{ percent(p.share_bp) }}</span><span v-if="shareable" class="num">{{ kip(shareOf(data.left, p.share_bp)) }}</span></div>
      </div>
      <p v-else class="text-muted note">{{ t('split.noPartners') }}</p>

      <div v-if="canSplit" class="acts">
        <v-btn v-if="data.partners.length" color="primary" variant="flat" :prepend-icon="ICON.payroll" :disabled="!shareable" @click="splitting = true">{{ t('split.button') }}</v-btn>
        <v-btn :color="data.partners.length ? undefined : 'primary'" :variant="data.partners.length ? 'outlined' : 'flat'" :prepend-icon="ICON.customer" @click="naming = true">{{ t('split.partners') }}</v-btn>
      </div>

      <section v-for="s in data.splits" :key="s.id" class="past" :class="{ void: s.status === 'VOID' }">
        <div class="past-head">
          <span><b>{{ shortDate(s.split_on) }}</b> · {{ s.split_no }}<template v-if="s.status === 'VOID'"> · {{ t('split.voided') }}: {{ s.void_reason }}</template></span>
          <v-btn v-if="canSplit && s.status === 'ACTIVE'" size="small" variant="text" color="error" :prepend-icon="ICON.void" @click="voiding = s">{{ t('common.void') }}</v-btn>
        </div>
        <div v-for="l in s.lines" :key="l.id" class="line part"><span>{{ l.partner.name }} · {{ percent(l.share_bp) }}</span><span class="num">{{ kip(l.amount) }}</span></div>
        <p v-if="s.note" class="text-muted note">{{ s.note }}</p>
      </section>
    </template>

    <SplitDialog v-if="data" v-model="splitting" :month="data" :wash-unpaid="washUnpaid" @saved="changed" @stale="load" />
    <PartnersDialog v-if="data" v-model="naming" :partners="data.partners" @saved="load" />
    <VoidDialog :model-value="!!voiding" :title="t('split.voidTitle', { no: voiding?.split_no || '' })" :action="doVoid" @update:model-value="voiding = null" @done="changed" />
  </v-card>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useApiError } from '@/composables/useApiError';
import { kip, shortDate } from '@/utils/format';
import { ICON } from '@/utils/icons';
import { percent, shareOf } from '@/utils/split';
import ErrorState from '@/components/ErrorState.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import PartnersDialog from './PartnersDialog.vue';
import SplitDialog from './SplitDialog.vue';

const props = defineProps({ period: { type: String, required: true }, washUnpaid: { type: Number, default: 0 } });
const emit = defineEmits(['changed']); // account balances moved
const { t } = useI18n();
const auth = useAuthStore();
const toMessage = useApiError();
const canSplit = computed(() => auth.can('money.adjust'));
const data = ref(null);
// everyone gets at least 1,000 kip out of what is left
const shareable = computed(() => data.value.partners.every((p) => shareOf(data.value.left, p.share_bp) > 0));
const error = ref('');
const splitting = ref(false);
const naming = ref(false);
const voiding = ref(null);

let seq = 0;
async function load() {
  const mine = ++seq;
  error.value = '';
  try {
    const res = await api(`/profit-splits?period=${props.period}`);
    if (mine === seq) data.value = res;
  } catch (err) {
    if (mine === seq) error.value = toMessage(err);
  }
}
watch(() => props.period, () => { data.value = null; load(); }, { immediate: true });

const doVoid = (reason) => api(`/profit-splits/${voiding.value.id}/void`, { method: 'POST', body: { reason } });
function changed() {
  load();
  emit('changed');
}
</script>

<style scoped>
.split {
  padding: var(--sp-3) var(--sp-5) var(--sp-4);
  margin-bottom: var(--sp-4);
}
h2 {
  font-size: var(--fs-lg);
  line-height: var(--lh-lao);
}
.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
  min-height: 48px;
  font-size: var(--fs-lg);
}
.line > span:first-child {
  min-width: 0;
  overflow-wrap: anywhere;
}
.line .num {
  white-space: nowrap;
}
small {
  font-weight: 400;
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
.line span small {
  display: block;
}
.result {
  min-height: 64px;
  border-top: 2px solid var(--c-border-strong);
  font-size: 20px;
  font-weight: 600;
  color: var(--c-success-strong);
}
.result.loss,
.bad {
  color: var(--c-error-strong);
}
.who {
  padding-top: var(--sp-2);
  border-top: 1px solid var(--c-border);
}
.part {
  min-height: 40px;
  font-size: var(--fs-md);
}
.note {
  margin: var(--sp-1) 0;
  font-size: var(--fs-sm);
}
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin-top: var(--sp-3);
}
.past {
  margin-top: var(--sp-4);
  padding-top: var(--sp-2);
  border-top: 1px solid var(--c-border);
}
.past-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
}
.void .num {
  text-decoration: line-through;
}
.void {
  color: var(--c-text-muted);
}
</style>
