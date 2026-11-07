<template>
  <v-dialog :model-value="modelValue" max-width="820" scrollable @update:model-value="$emit('update:modelValue', $event)">
    <v-card>
      <DialogHeader :title="t('dupes.title')" icon="mdi-account-multiple-check-outline" @close="$emit('update:modelValue', false)" />
      <v-card-text>
        <p class="text-muted hint">{{ t('dupes.hint') }}</p>
        <div v-for="(g, i) in groups" :key="i" class="group">
          <div class="group-head">
            <v-chip size="small" :color="g.reason === 'PHONE' ? 'error' : 'warning'" variant="tonal" label>{{ t(`dupes.reason.${g.reason}`) }}</v-chip>
          </div>
          <v-table density="compact">
            <colgroup>
              <col class="w-code" /><col /><col /><col class="w-phone" /><col class="w-num" /><col class="w-num" /><col class="w-act" />
            </colgroup>
            <thead>
              <tr>
                <th>{{ t('master.code') }}</th>
                <th>{{ t('master.name') }}</th>
                <th>{{ t('places.village') }}</th>
                <th>{{ t('master.phone') }}</th>
                <th class="num">{{ t('tanks.held') }}</th>
                <th class="num">{{ t('customers.balanceDue') }}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in g.customers" :key="c.id">
                <td class="nowrap">{{ c.code }}</td>
                <td>{{ c.name }}</td>
                <td>{{ c.village }}</td>
                <td class="nowrap">{{ c.phone }}</td>
                <td class="num">{{ c.tanks_held ? qty(c.tanks_held) : '' }}</td>
                <td class="num">{{ c.balance_due ? kip(c.balance_due) : '' }}</td>
                <td class="acts"><RowAction v-if="canEdit" :icon="ICON.edit" :tip="t('common.edit')" @click="$emit('edit', c)" /></td>
              </tr>
            </tbody>
          </v-table>
        </div>
        <EmptyState v-if="!groups.length" icon="mdi-check-circle-outline" :title="t('dupes.none')" />
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script setup>
// Customers that may be one person entered twice: the same phone number, or the same name in one village.
// Read only: the owner checks each group, fixes the details, or deactivates the extra one.
import { useI18n } from 'vue-i18n';
import DialogHeader from '@/components/DialogHeader.vue';
import EmptyState from '@/components/EmptyState.vue';
import RowAction from '@/components/RowAction.vue';
import { kip, qty } from '@/utils/format';
import { ICON } from '@/utils/icons';

defineProps({
  modelValue: { type: Boolean, default: false },
  groups: { type: Array, default: () => [] },
  canEdit: { type: Boolean, default: false },
});
defineEmits(['update:modelValue', 'edit']);
const { t } = useI18n();
</script>

<style scoped>
.hint {
  font-size: var(--fs-xs);
  margin-bottom: var(--sp-3);
}
.group {
  border: 1px solid var(--c-border);
  border-radius: var(--r-sm);
  margin-bottom: var(--sp-3);
  overflow-x: auto;
}
.group-head {
  padding: var(--sp-2) var(--sp-3);
  background: var(--c-bg);
}
.acts {
  text-align: right;
}
/* one column grid for every group, so the groups line up */
.group :deep(table) {
  table-layout: fixed;
  min-width: 760px;
}
.group :deep(td.nowrap) {
  white-space: nowrap;
}
.w-code {
  width: 80px;
}
.w-phone {
  width: 160px;
}
.w-num {
  width: 110px;
}
.w-act {
  width: 52px;
}
</style>
