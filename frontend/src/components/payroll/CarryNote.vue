<template>
  <!-- Pay is rounded to whole thousands; the few kip left over move to the next payment.
       The row says so in two words; the sum is behind ⓘ (tap on a phone). -->
  <v-tooltip :text="sum" location="bottom" max-width="320" v-bind="tapTip">
    <template #activator="{ props: tip }">
      <span v-bind="tip" class="carry-note text-muted sub" tabindex="0" :aria-label="sum" @click.stop>
        {{ t('washPay.rounded') }}<v-icon icon="mdi-information-outline" size="14" class="ml-1" />
      </span>
    </template>
  </v-tooltip>
</template>

<script setup>
import { tapTip } from '@/utils/tapTip';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { kip } from '@/utils/format';

// base: what was earned; cin: leftover brought from the last payment; cout: leftover kept for the next one
const props = defineProps({
  base: { type: Number, required: true },
  cin: { type: Number, default: 0 },
  cout: { type: Number, default: 0 },
});
const { t } = useI18n();
const sum = computed(() => [
  `${t('washPay.earned')} ${kip(props.base)}`,
  props.cin ? `+ ${t('washPay.carryInLong')} ${kip(props.cin)}` : '',
  props.cout ? `− ${t('washPay.carryOutLong')} ${kip(props.cout)}` : '',
  `= ${kip(props.base + props.cin - props.cout)} ${t('common.kip')}`,
].filter(Boolean).join(' '));
</script>

<style scoped>
.carry-note {
  display: inline-flex;
  align-items: center;
  cursor: help;
}
</style>
