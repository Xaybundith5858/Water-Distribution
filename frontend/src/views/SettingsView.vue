<template>
  <div>
    <PageHeader :title="t('nav.settings')" :subtitle="t('settings.subtitle')" />
    <v-card>
      <v-tabs v-model="tab" color="primary" density="comfortable" show-arrows class="px-2">
        <v-tab v-if="canCompany" value="company">{{ t('settings.company') }}</v-tab>
        <v-tab v-for="s in sections" :key="s.entity" :value="s.entity">{{ t(s.title) }}</v-tab>
        <v-tab v-if="canUsers" value="users">{{ t('settings.users') }}</v-tab>
        <v-tab v-if="canUsers" value="roles">{{ t('settings.roles') }}</v-tab>
      </v-tabs>
      <v-divider />
      <CompanyPanel v-if="canCompany && tab === 'company'" />
      <MasterCrud
        v-for="s in sections"
        v-show="tab === s.entity"
        :key="s.entity"
        :entity="s.entity"
        :title="t(s.title)"
        :icon="s.icon"
        :write-permission="s.write"
        :fields="s.fields"
      />
      <UsersPanel v-if="canUsers" v-show="tab === 'users'" />
      <RolesPanel v-if="canUsers && tab === 'roles'" />
    </v-card>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import { useLookup } from '@/composables/useLookups';
import PageHeader from '@/components/PageHeader.vue';
import MasterCrud from '@/components/MasterCrud.vue';
import UsersPanel from '@/components/settings/UsersPanel.vue';
import CompanyPanel from '@/components/settings/CompanyPanel.vue';
import RolesPanel from '@/components/settings/RolesPanel.vue';

const { t } = useI18n();
const auth = useAuthStore();
const employees = useLookup('employees');

const kinds = ['FILL', 'WATER', 'CAP', 'MATERIAL', 'TANK'];
const ALL = [
  {
    entity: 'employees', title: 'settings.employees', icon: 'mdi-account-hard-hat-outline', write: 'settings.manage',
    fields: [
      { key: 'code', label: 'master.code', column: true, hint: 'master.codeHint' },
      { key: 'nickname', label: 'settings.nickname', column: true, required: true },
      { key: 'full_name', label: 'settings.fullName', column: true },
      { key: 'phone', label: 'master.phone', column: true },
      { key: 'position', label: 'settings.position', column: true },
      ...(auth.can('payroll.manage') ? [{ key: 'monthly_salary', label: 'settings.salary', type: 'lak', column: true, blankZero: true }] : []),
      { key: 'is_washer', label: 'settings.isWasher', type: 'bool', column: true },
      { key: 'note', label: 'common.note', wide: true },
    ],
  },
  {
    entity: 'money-accounts', title: 'settings.moneyAccounts', icon: 'mdi-wallet-outline', write: 'money.manage',
    fields: [
      { key: 'name', label: 'master.name', column: true, required: true },
      { key: 'type', label: 'settings.accountType', options: (tt) => ['CASH', 'BANK'].map((v) => ({ value: v, title: tt(`money.type.${v}`) })), column: true, filter: true, required: true, default: 'CASH' },
      { key: 'holder_employee_id', label: 'settings.holder', options: () => employees.items.value.map((e) => ({ value: e.id, title: e.nickname })), column: true },
      { key: 'bank_name', label: 'settings.bankName', column: true },
      { key: 'account_no', label: 'settings.accountNo' },
    ],
  },
  {
    entity: 'products', title: 'settings.products', icon: 'mdi-package-variant-closed', write: 'products.manage',
    fields: [
      { key: 'code', label: 'master.code', column: true, required: true },
      { key: 'name', label: 'master.name', column: true, required: true, wide: true },
      { key: 'kind', label: 'settings.kind', options: (tt) => kinds.map((v) => ({ value: v, title: tt(`settings.kinds.${v}`) })), column: true, filter: true, required: true, default: 'WATER' },
      { key: 'unit', label: 'settings.unit', column: true, required: true },
      { key: 'sale_price', label: 'settings.salePrice', type: 'lak', column: true, hint: 'settings.salePriceHint' },
      { key: 'min_stock', label: 'settings.minStock', type: 'int' },
      { key: 'is_sellable', label: 'settings.sellable', type: 'bool', column: true },
      { key: 'track_stock', label: 'settings.trackStock', type: 'bool', column: true },
      { key: 'stock_qty', label: 'settings.stock', type: 'int', column: true, display: true },
    ],
  },
  {
    entity: 'vehicles', title: 'settings.vehicles', icon: 'mdi-truck-outline', write: 'settings.manage',
    fields: [
      { key: 'plate_no', label: 'settings.plate', column: true, required: true },
      { key: 'name', label: 'master.name', column: true },
    ],
  },
  {
    entity: 'expense-categories', title: 'settings.expenseCategories', icon: 'mdi-shape-outline', write: 'settings.manage',
    fields: [
      { key: 'code', label: 'master.code', column: true, required: true },
      { key: 'name', label: 'master.name', column: true, required: true },
    ],
  },
  {
    entity: 'suppliers', title: 'settings.suppliers', icon: 'mdi-store-outline', write: 'purchases.manage',
    fields: [
      { key: 'name', label: 'master.name', column: true, required: true },
      { key: 'phone', label: 'master.phone', column: true },
      { key: 'address', label: 'customers.address', column: true, wide: true },
      { key: 'note', label: 'common.note', wide: true },
    ],
  },
];
const sections = computed(() => ALL.filter((s) => auth.can(s.write)));
const canUsers = computed(() => auth.can('users.manage'));
const canCompany = computed(() => auth.can('settings.manage'));
const tab = ref(canCompany.value ? 'company' : sections.value[0]?.entity ?? (canUsers.value ? 'users' : null));
</script>
