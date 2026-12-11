<template>
  <div :class="{ 'has-save-bar': dirty }">
    <div class="filter-bar">
      <p class="text-muted hint">{{ t('roles.hint') }}</p>
      <v-spacer />
      <span v-if="!dirty" class="text-muted no-change">{{ t('common.noChanges') }}</span>
      <v-btn variant="text" :disabled="!dirty || saving" @click="reset">{{ t('roles.undo') }}</v-btn>
      <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="!dirty" @click="save">{{ t('common.save') }}</v-btn>
    </div>
    <v-alert v-if="error" type="error" density="compact" class="ma-4">{{ error }}</v-alert>
    <v-skeleton-loader v-if="!data && !error" type="table" />

    <div v-else-if="data" class="matrix-wrap">
      <table class="matrix">
        <thead>
          <tr>
            <th class="perm-col">{{ t('roles.permission') }}</th>
            <th v-for="r in data.roles" :key="r.id" class="role-col" :class="{ changed: changedIds.includes(r.id), locked: !r.editable }">{{ roleLabel(r) }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in groups" :key="g.key">
            <tr class="group-row">
              <td :colspan="data.roles.length + 1">{{ t(`permGroup.${g.key}`) }}</td>
            </tr>
            <tr v-for="p in g.codes" :key="p">
              <td class="perm-col">
                {{ t(`perm.${p}`) }}
                <span v-if="data.implies[p]" class="text-muted sub needs">{{ t('roles.needs', { list: data.implies[p].map((c) => t(`perm.${c}`)).join(', ') }) }}</span>
              </td>
              <td v-for="r in data.roles" :key="r.id" class="role-col" :class="{ locked: !r.editable }">
                <v-checkbox-btn
                  :model-value="has(r, p)"
                  :disabled="!r.editable || saving"
                  :aria-label="`${roleLabel(r)}: ${t(`perm.${p}`)}`"
                  color="primary"
                  density="compact"
                  class="justify-center"
                  @update:model-value="(on) => toggle(r, p, on)"
                />
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <!-- With unsaved ticks the save buttons stay fixed at the bottom of the screen, right of the sidebar (the table is long) -->
    <div v-if="dirty" class="sticky-save" :style="{ left: mdAndUp ? '244px' : '0' }">
      <span class="text-muted">{{ t('roles.unsaved', { n: changedIds.length }) }}</span>
      <v-spacer />
      <v-btn variant="text" :disabled="saving" @click="reset">{{ t('roles.undo') }}</v-btn>
      <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" @click="save">{{ t('common.save') }}</v-btn>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';

const { t, te } = useI18n();
const { mdAndUp } = useDisplay();
const notify = useNotifyStore();
const toMessage = useApiError();

const data = ref(null);
const draft = ref({}); // role id -> Set of codes
const error = ref('');
const saving = ref(false);

async function load() {
  error.value = '';
  try {
    data.value = await api('/roles/permissions');
    reset();
  } catch (err) {
    error.value = toMessage(err);
  }
}
onMounted(load);

function reset() {
  draft.value = Object.fromEntries(data.value.roles.map((r) => [r.id, new Set(r.permissions)]));
}

// Group rows by the part before the dot, keeping the server's order
const groups = computed(() => {
  const out = [];
  for (const p of data.value?.permissions || []) {
    const key = p.split('.')[0];
    if (out.at(-1)?.key !== key) out.push({ key, codes: [] });
    out.at(-1).codes.push(p);
  }
  return out;
});

const roleLabel = (r) => (te(`users.roles.${r.code}`) ? t(`users.roles.${r.code}`) : r.name);
const has = (r, p) => draft.value[r.id]?.has(p) ?? false;

// Ticking adds what the permission needs; unticking removes what depends on it (same rule as the API)
function toggle(r, p, on) {
  const set = new Set(draft.value[r.id]);
  const implies = data.value.implies;
  const add = (c) => {
    if (set.has(c)) return;
    set.add(c);
    (implies[c] || []).forEach(add);
  };
  const remove = (c) => {
    if (!set.has(c)) return;
    set.delete(c);
    Object.entries(implies).filter(([, needs]) => needs.includes(c)).forEach(([dep]) => remove(dep));
  };
  if (on) add(p);
  else remove(p);
  draft.value = { ...draft.value, [r.id]: set };
}

const same = (a, b) => a.size === b.length && b.every((c) => a.has(c));
const changedIds = computed(() => (data.value?.roles || []).filter((r) => r.editable && !same(draft.value[r.id] || new Set(), r.permissions)).map((r) => r.id));
const dirty = computed(() => changedIds.value.length > 0);

async function save() {
  saving.value = true;
  error.value = '';
  try {
    for (const id of changedIds.value) {
      const permissions = data.value.permissions.filter((p) => draft.value[id].has(p));
      const saved = await api(`/roles/${id}/permissions`, { method: 'PUT', body: { permissions } });
      data.value.roles = data.value.roles.map((r) => (r.id === id ? { ...r, permissions: saved.permissions } : r));
    }
    reset();
    notify.success(t('common.saved'));
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.has-save-bar {
  padding-bottom: 72px;
}
.sticky-save {
  position: fixed;
  right: 0;
  bottom: 0;
  z-index: 5;
  box-shadow: 0 -4px 12px rgb(15 27 45 / 0.06);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-3) var(--sp-4);
  border-top: 1px solid var(--c-border);
  background: var(--c-surface);
  font-size: var(--fs-sm);
}
.hint {
  font-size: var(--fs-sm);
  margin: 0;
  max-width: 640px;
}
.matrix-wrap {
  overflow-x: auto;
}
.matrix {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}
.matrix th,
.matrix td {
  border-bottom: 1px solid var(--c-border);
  padding: var(--sp-2) var(--sp-3);
  text-align: left;
}
.matrix thead th {
  color: var(--c-text-muted);
  font-weight: 500;
  white-space: nowrap;
}
.perm-col {
  min-width: 220px;
}
.role-col {
  width: 110px;
  text-align: center !important;
}
.role-col.changed {
  color: var(--c-primary) !important;
}
.group-row td {
  background: var(--c-bg);
  font-weight: 600;
  padding-top: var(--sp-2);
}
.needs {
  display: block;
}
/* Phones: the locked ADMIN column says nothing new, so give its width to the others */
@media (max-width: 600px) {
  .role-col.locked {
    display: none;
  }
  .perm-col {
    min-width: 110px;
  }
  .matrix thead th {
    white-space: normal;
    font-size: var(--fs-xs);
  }
  .role-col {
    width: 64px;
    padding-left: var(--sp-1);
    padding-right: var(--sp-1);
  }
}
</style>
