<template>
  <div>
    <div class="filter-bar">
      <v-text-field v-model="search" :label="t('common.search')" prepend-inner-icon="mdi-magnify" density="compact" hide-details clearable class="grow" />
      <v-select v-model="list.filters.active" :items="activeItems" :label="t('common.status')" density="compact" hide-details />
      <v-spacer />
      <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">{{ t('users.add') }}</v-btn>
    </div>
    <v-alert v-if="list.error.value" type="error" density="compact" class="ma-4">{{ list.error.value }}</v-alert>

    <v-data-table
      :headers="headers"
      :items="list.rows.value"
      :loading="list.loading.value"
      :items-per-page="-1"
      hide-default-footer
      density="comfortable"
      class="row-click"
      v-key-rows
      @click:row="(_, { item }) => openEdit(item)"
    >
      <template #item.username="{ item }">
        <span class="strong">{{ item.username }}</span>
        <span v-if="item.id === auth.user?.id" class="text-muted sub ml-1">{{ t('users.you') }}</span>
      </template>
      <template #item.role="{ item }">{{ roleLabel(item.role) }}</template>
      <template #item.employee="{ item }">{{ item.employee?.nickname }}</template>
      <template #item.last_login_at="{ value }">{{ value ? shortDateTime(value) : t('users.never') }}</template>
      <template #item.is_active="{ value }">
        <StatusChip v-if="!value" value="INACTIVE" />
      </template>
      <template #item.actions="{ item }">
        <span class="row-acts">
          <RowAction :icon="ICON.password" :tip="t('users.resetPassword')" @click="openPassword(item)" />
        </span>
      </template>
      <template #no-data>
        <EmptyState icon="mdi-account-key-outline" :title="t('master.empty')" />
      </template>
    </v-data-table>

    <!-- Add / edit account -->
    <v-dialog :fullscreen="xs" v-model="dialog" max-width="520" persistent>
      <v-card>
        <DialogHeader :title="editing ? `${t('common.edit')} · ${editing.username}` : t('users.add')" :icon="ICON.user" :disabled="saving" @close="dialog = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <v-text-field v-if="!editing" v-model="form.username" :label="`${t('users.username')} *`" :hint="t('users.usernameHint')" :error-messages="check.msg('username')" persistent-hint autocomplete="off" class="mb-4" />
          <PasswordField v-if="!editing" v-model="form.password" :label="`${t('users.password')} *`" class="mb-4" :error-messages="check.msg('password')" />
          <v-select v-model="form.role_id" :items="roleItems" :label="`${t('users.role')} *`" :error-messages="check.msg('role_id')" :disabled="isSelf" :hint="roleHint" persistent-hint class="mb-4" />
          <v-select v-model="form.employee_id" :items="employeeItems" :label="t('users.employee')" :hint="t('users.employeeHint')" persistent-hint clearable />
          <v-switch v-if="editing" v-model="form.is_active" :label="t('master.active')" :disabled="isSelf" color="primary" hide-details density="compact" class="mt-2" />
          <p v-if="isSelf" class="text-muted sub mt-1">{{ t('users.selfHint') }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="dialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- New password -->
    <v-dialog v-model="pwDialog" max-width="440" persistent>
      <v-card>
        <DialogHeader :title="`${t('users.resetPassword')} · ${pwUser?.username || ''}`" :icon="ICON.password" :disabled="saving" @close="pwDialog = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="pwError" type="error" density="compact" class="mb-3">{{ pwError }}</v-alert>
          <PasswordField v-model="newPassword" :label="`${t('users.newPassword')} *`" :error-messages="pwCheck.msg('password')" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="pwDialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="pwCheck.submit(savePassword)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { mobileKeep } from '@/utils/mobileCards';
import { useFormCheck, need } from '@/composables/useFormCheck';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useLookup } from '@/composables/useLookups';
import { useApiError } from '@/composables/useApiError';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import PasswordField from './PasswordField.vue';
import { shortDateTime } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import RowAction from '@/components/RowAction.vue';

const { t, te } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const employees = useLookup('employees');

const list = useList('/users', { q: '', active: 'true' });
const roles = ref([]);
onMounted(async () => {
  list.load();
  try {
    roles.value = (await api('/roles')).data;
  } catch (err) {
    list.error.value = toMessage(err);
  }
});

const search = ref('');
let timer = null;
watch(search, (v) => {
  clearTimeout(timer);
  timer = setTimeout(() => { list.filters.q = v || ''; }, 300);
});

const activeItems = computed(() => [
  { value: 'true', title: t('master.activeOnly') },
  { value: 'false', title: t('master.inactiveOnly') },
  { value: 'all', title: t('master.all') },
]);
const headers = computed(() => mobileKeep([
  { title: t('users.username'), key: 'username', sortable: false },
  { title: t('users.role'), key: 'role', sortable: false },
  { title: t('users.employee'), key: 'employee', sortable: false },
  { title: t('users.lastLogin'), key: 'last_login_at', sortable: false },
  { title: '', key: 'is_active', sortable: false },
  { title: '', key: 'actions', sortable: false, align: 'end' },
], ['username', 'role', 'is_active']));

const roleLabel = (r) => (r && te(`users.roles.${r.code}`) ? t(`users.roles.${r.code}`) : r?.name);
const roleItems = computed(() => roles.value.map((r) => ({ value: r.id, title: roleLabel(r) })));
const employeeItems = computed(() => employees.items.value.map((e) => ({ value: e.id, title: e.nickname })));
const roleHint = computed(() => {
  const code = roles.value.find((r) => r.id === form.value.role_id)?.code;
  return code && te(`users.roleHint.${code}`) ? t(`users.roleHint.${code}`) : '';
});

const dialog = ref(false);
const editing = ref(null);
const form = ref({});
const saving = ref(false);
const formError = ref('');
const isSelf = computed(() => !!editing.value && editing.value.id === auth.user?.id);
const pwRule = (v) => need(v) || ((v || '').length < 8 && 'passwordMin');
const check = useFormCheck(() => (editing.value
  ? { role_id: need(form.value.role_id) }
  : {
    username: need(form.value.username) || (!/^[A-Za-z0-9_.-]{3,60}$/.test(form.value.username) && 'username'),
    password: pwRule(form.value.password),
    role_id: need(form.value.role_id),
  }));
const pwCheck = useFormCheck(() => ({ password: pwRule(newPassword.value) }));

function openCreate() {
  editing.value = null;
  formError.value = '';
  check.reset();
  form.value = { username: '', password: '', role_id: roles.value.find((r) => r.code === 'STAFF')?.id ?? null, employee_id: null };
  dialog.value = true;
}

function openEdit(row) {
  editing.value = row;
  formError.value = '';
  check.reset();
  form.value = { role_id: row.role_id, employee_id: row.employee_id, is_active: row.is_active };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    if (editing.value) {
      const body = { employee_id: form.value.employee_id ?? null };
      // Your own role and status are locked; sending them unchanged would still be refused by the API
      if (!isSelf.value) Object.assign(body, { role_id: form.value.role_id, is_active: form.value.is_active });
      await api(`/users/${editing.value.id}`, { method: 'PATCH', body });
    } else {
      await api('/users', { method: 'POST', body: { ...form.value, username: form.value.username.trim() } });
    }
    dialog.value = false;
    notify.success(t('common.savedNamed', { name: editing.value?.username || form.value.username.trim() }));
    list.load();
  } catch (err) {
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

const pwDialog = ref(false);
const pwUser = ref(null);
const newPassword = ref('');
const pwError = ref('');

function openPassword(row) {
  pwUser.value = row;
  newPassword.value = '';
  pwError.value = '';
  pwCheck.reset();
  pwDialog.value = true;
}

async function savePassword() {
  saving.value = true;
  pwError.value = '';
  try {
    await api(`/users/${pwUser.value.id}/password`, { method: 'POST', body: { password: newPassword.value } });
    pwDialog.value = false;
    newPassword.value = '';
    notify.success(t('users.passwordSaved', { name: pwUser.value.username }));
  } catch (err) {
    pwError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>
