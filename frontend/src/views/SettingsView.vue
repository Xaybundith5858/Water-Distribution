<template>
  <div>
    <PageHeader :title="t('nav.settings')" :subtitle="t('settings.subtitle')" />
    <v-card class="settings-card">
      <!-- 11 sections do not fit one tab row on a tablet or phone: grouped list on desktop, a picker below 960px -->
      <nav v-if="mdAndUp" class="settings-nav" :aria-label="t('nav.settings')">
        <template v-for="g in groups" :key="g.key">
          <div class="settings-group">{{ t(`settings.group.${g.key}`) }}</div>
          <button
            v-for="it in g.items"
            :key="it.value"
            type="button"
            class="settings-item"
            :class="{ active: tab === it.value }"
            :aria-current="tab === it.value ? 'page' : undefined"
            @click="tab = it.value"
          >
            <v-icon :icon="it.icon" size="18" />
            <span>{{ it.title }}</span>
          </button>
        </template>
      </nav>
      <div class="settings-body">
        <div v-if="!mdAndUp" class="settings-pick">
          <v-select v-model="tab" :items="pickItems" :label="t('settings.section')" hide-details density="comfortable" />
        </div>
        <CompanyPanel v-if="canCompany && tab === 'company'" />
        <!-- only the open section is built (all eight tables used to load for any tab) -->
        <template v-for="s in sections" :key="s.entity">
        <MasterCrud
          v-if="tab === s.entity"
          :entity="s.entity"
          :title="t(s.title)"
          :icon="s.icon"
          :write-permission="s.write"
          :fields="s.fields"
        />
        </template>
        <PlacesPanel v-if="canPlaces && tab === 'places'" />
        <UsersPanel v-if="canUsers && tab === 'users'" />
        <RolesPanel v-if="canUsers && tab === 'roles'" />
      </div>
    </v-card>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import { useLookup } from '@/composables/useLookups';
import PageHeader from '@/components/PageHeader.vue';
import MasterCrud from '@/components/MasterCrud.vue';
import UsersPanel from '@/components/settings/UsersPanel.vue';
import CompanyPanel from '@/components/settings/CompanyPanel.vue';
import RolesPanel from '@/components/settings/RolesPanel.vue';
import PlacesPanel from '@/components/settings/PlacesPanel.vue';

const { t } = useI18n();
const auth = useAuthStore();
const { mdAndUp } = useDisplay();
const route = useRoute();
const router = useRouter();
const employees = useLookup('employees');
const positions = useLookup('list-items', '&list_key=POSITION');
const LIST_KEYS = ['POSITION', 'SKIP_REASON'];
// Picking a driver's position switches "can drive" on; the switch is still the user's to change. Positions are an
// editable list with no code, so the name decides. Moving on to another position undoes only what this switched on.
const isDriverPosition = (id) => /ຂັບ|ขับ|driv/i.test(positions.items.value.find((p) => p.id === id)?.name ?? '');
let autoDriver = null; // the open form whose switch was turned on here
function onPosition(id, form) {
  if (isDriverPosition(id)) {
    if (!form.is_driver) { form.is_driver = true; autoDriver = form; }
  } else if (autoDriver === form) {
    form.is_driver = false;
    autoDriver = null;
  }
}

const kinds = ['FILL', 'WATER', 'CAP', 'MATERIAL', 'TANK'];
const ALL = [
  {
    entity: 'employees', title: 'settings.employees', icon: 'mdi-account-hard-hat-outline', write: 'settings.manage',
    fields: [
      { key: 'code', label: 'master.code', column: true, readonly: true },
      { key: 'nickname', label: 'settings.nickname', column: true, required: true },
      { key: 'full_name', label: 'settings.fullName', column: true },
      { key: 'phone', label: 'master.phone', column: true, type: 'phone' },
      { key: 'position_id', label: 'settings.position', hint: 'settings.positionHint', options: () => positions.items.value.map((p) => ({ value: p.id, title: p.name })), onPick: onPosition },
      { key: 'position_name', label: 'settings.position', column: true, display: true },
      ...(auth.can('payroll.manage') ? [{ key: 'monthly_salary', label: 'settings.salary', type: 'lak', column: true, blankZero: true }] : []),
      { key: 'is_washer', label: 'settings.isWasher', type: 'bool', column: true },
      { key: 'is_driver', label: 'settings.isDriver', type: 'bool', column: true },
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
    entity: 'list-items', title: 'lists.title', icon: 'mdi-format-list-bulleted', write: 'settings.manage',
    fields: [
      { key: 'list_key', label: 'lists.list', options: (tt) => LIST_KEYS.map((v) => ({ value: v, title: tt(`lists.key.${v}`) })), column: true, filter: true, required: true, createOnly: true, default: 'POSITION' },
      { key: 'name', label: 'master.name', column: true, required: true },
      { key: 'sort_order', label: 'lists.sortOrder', type: 'int', column: true, hint: 'lists.sortHint' },
    ],
  },
  {
    entity: 'suppliers', title: 'settings.suppliers', icon: 'mdi-store-outline', write: 'purchases.manage',
    fields: [
      { key: 'name', label: 'master.name', column: true, required: true },
      { key: 'phone', label: 'master.phone', column: true, type: 'phone' },
      { key: 'address', label: 'customers.address', column: true, wide: true },
      { key: 'note', label: 'common.note', wide: true },
    ],
  },
];
const sections = computed(() => ALL.filter((s) => auth.can(s.write)));
const canUsers = computed(() => auth.can('users.manage'));
const canCompany = computed(() => auth.can('settings.manage'));
const canPlaces = computed(() => auth.can('customers.manage'));

// Groups: the shop and who can use it; the people, money and things the daily work uses; the pick lists
const GROUPS = [
  { key: 'shop', items: ['company', 'users', 'roles'] },
  { key: 'master', items: ['employees', 'money-accounts', 'products', 'vehicles', 'suppliers'] },
  { key: 'lists', items: ['expense-categories', 'list-items', 'places'] },
];
const available = computed(() => {
  const m = new Map(sections.value.map((x) => [x.entity, { value: x.entity, title: t(x.title), icon: x.icon }]));
  if (canCompany.value) m.set('company', { value: 'company', title: t('settings.company'), icon: 'mdi-storefront-outline' });
  if (canUsers.value) {
    m.set('users', { value: 'users', title: t('settings.users'), icon: 'mdi-account-key-outline' });
    m.set('roles', { value: 'roles', title: t('settings.roles'), icon: 'mdi-shield-account-outline' });
  }
  if (canPlaces.value) m.set('places', { value: 'places', title: t('places.title'), icon: 'mdi-map-marker-outline' });
  return m;
});
const groups = computed(() =>
  GROUPS.map((g) => ({ key: g.key, items: g.items.map((v) => available.value.get(v)).filter(Boolean) })).filter((g) => g.items.length),
);
const pickItems = computed(() => groups.value.flatMap((g) => g.items.map((it) => ({ value: it.value, title: `${t(`settings.group.${g.key}`)} · ${it.title}` }))));
const first = () => groups.value[0]?.items[0]?.value ?? null;
// The open section is kept in ?tab= so a refresh or a shared link opens the same one
const tab = ref(available.value.has(route.query.tab) ? route.query.tab : first());
watch(tab, (v) => { if (v && route.query.tab !== v) router.replace({ query: { ...route.query, tab: v } }); });
</script>

<style scoped>
.settings-card {
  display: flex;
  align-items: stretch;
  min-height: 480px;
}
.settings-nav {
  flex: 0 0 220px;
  padding: var(--sp-2) var(--sp-3) var(--sp-5);
  border-right: 1px solid var(--c-divider);
  background: var(--c-surface-2);
}
.settings-group {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
  padding: var(--sp-4) var(--sp-3) var(--sp-1);
}
.settings-item {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  width: 100%;
  min-height: 38px;
  padding: 6px var(--sp-3);
  margin-bottom: 2px;
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
  border-radius: var(--r-sm);
  color: var(--c-text);
  font-size: var(--fs-md);
  text-align: left;
  line-height: var(--lh-lao);
}
.settings-item .v-icon {
  color: var(--c-text-muted);
}
.settings-item:hover {
  background: var(--c-hover);
}
.settings-item:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
.settings-item.active {
  background: var(--c-primary-soft);
  color: var(--c-primary-hover);
  font-weight: 500;
}
.settings-item.active .v-icon {
  color: var(--c-primary);
}
.settings-body {
  flex: 1 1 auto;
  min-width: 0;
}
.settings-pick {
  padding: var(--sp-4) var(--sp-4) 0;
}
</style>
