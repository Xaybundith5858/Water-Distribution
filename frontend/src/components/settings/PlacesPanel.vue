<template>
  <div class="places">
    <p class="text-muted hint">{{ t('places.hint') }}</p>
    <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
    <div class="cols">
      <section v-for="lv in levels" :key="lv.level" class="col">
        <header class="col-head">
          <span class="col-title">{{ t(lv.label) }}</span>
          <span class="text-muted count">{{ rows[lv.level].length || '' }}</span>
        </header>
        <template v-if="!lv.parent || picked[lv.parent]">
          <div v-if="canWrite" class="add-row">
            <v-text-field
              v-model="newName[lv.level]"
              :placeholder="t('places.add', { what: t(lv.label) })"
              density="compact"
              hide-details
              @keyup.enter="add(lv)"
            />
            <v-btn icon="mdi-plus" size="small" variant="tonal" color="primary" :disabled="!newName[lv.level].trim()" :aria-label="t('common.add')" @click="add(lv)" />
          </div>
          <v-list density="compact" class="col-list" :aria-label="t(lv.label)">
            <v-list-item
              v-for="r in rows[lv.level]"
              :key="r.id"
              :active="picked[lv.level] === r.id"
              color="primary"
              :class="{ off: !r.is_active }"
              @click="pick(lv.level, r.id)"
            >
              <v-list-item-title>{{ r.name }}</v-list-item-title>
              <template #append>
                <v-btn v-if="canWrite" icon="mdi-pencil-outline" size="x-small" variant="text" class="row-edit" :aria-label="t('common.edit')" @click.stop="startEdit(r, lv)" />
                <v-icon v-else-if="lv.level !== 'VILLAGE'" icon="mdi-chevron-right" size="18" />
              </template>
            </v-list-item>
            <div v-if="!rows[lv.level].length && !loading[lv.level]" class="text-muted empty">{{ t('places.none') }}</div>
          </v-list>
        </template>
        <div v-else class="text-muted empty">{{ t('places.pickFirst', { what: t(levels.find((l) => l.level === lv.parent).label) }) }}</div>
      </section>
    </div>

    <v-dialog v-model="editOpen" max-width="400">
      <v-card v-if="editing">
        <DialogHeader :title="`${t('common.edit')} · ${t(editing.lv.label)}`" :icon="ICON.place" :disabled="saving" @close="editOpen = false" />
        <v-card-text class="pt-4">
          <v-alert v-if="editError" type="error" density="compact" class="mb-3">{{ editError }}</v-alert>
          <v-text-field v-model="editing.name" :label="`${t('master.name')} *`" autofocus :error-messages="editCheck.msg('name')" @keyup.enter="editCheck.submit(saveEdit)" />
          <v-switch v-model="editing.is_active" :label="t('master.active')" color="primary" hide-details density="compact" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="editOpen = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="editCheck.submit(saveEdit)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { useFormCheck, need } from '@/composables/useFormCheck';
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';

// Province | district | village in three columns: pick one to see what is inside it.
// Places are never deleted (customers point at them); an unused one can be switched off.
const { t } = useI18n();
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();
const canWrite = computed(() => auth.can('customers.manage'));

const levels = [
  { level: 'PROVINCE', label: 'places.province', parent: null },
  { level: 'DISTRICT', label: 'places.district', parent: 'PROVINCE' },
  { level: 'VILLAGE', label: 'places.village', parent: 'DISTRICT' },
];
const child = { PROVINCE: 'DISTRICT', DISTRICT: 'VILLAGE', VILLAGE: null };
const rows = reactive({ PROVINCE: [], DISTRICT: [], VILLAGE: [] });
const picked = reactive({ PROVINCE: null, DISTRICT: null, VILLAGE: null });
const loading = reactive({ PROVINCE: false, DISTRICT: false, VILLAGE: false });
const newName = reactive({ PROVINCE: '', DISTRICT: '', VILLAGE: '' });
const error = ref('');

async function load(level) {
  const parent = levels.find((l) => l.level === level).parent;
  if (parent && !picked[parent]) {
    rows[level] = [];
    return;
  }
  loading[level] = true;
  try {
    const q = parent ? `&parent_id=${picked[parent]}` : '';
    rows[level] = (await api(`/master/areas?level=${level}&active=all&limit=200${q}`)).data;
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    loading[level] = false;
  }
}

async function pick(level, id) {
  picked[level] = id;
  for (let next = child[level]; next; next = child[next]) {
    picked[next] = null;
    rows[next] = [];
  }
  if (child[level]) await load(child[level]);
}

async function add(lv) {
  const name = newName[lv.level].trim();
  if (!name) return;
  error.value = '';
  try {
    const row = await api('/master/areas', { method: 'POST', body: { level: lv.level, name, parent_id: lv.parent ? picked[lv.parent] : undefined } });
    newName[lv.level] = '';
    await load(lv.level);
    if (lv.level !== 'VILLAGE') await pick(lv.level, row.id);
    notify.success(t('common.saved'));
  } catch (err) {
    error.value = toMessage(err);
  }
}

const editOpen = ref(false);
const editing = ref(null);
const editError = ref('');
const saving = ref(false);
function startEdit(r, lv) {
  editing.value = { id: r.id, name: r.name, is_active: r.is_active, lv };
  editError.value = '';
  editCheck.reset();
  editOpen.value = true;
}
const editCheck = useFormCheck(() => ({ name: need(editing.value?.name) }));
async function saveEdit() {
  if (!editing.value.name.trim() || saving.value) return;
  saving.value = true;
  editError.value = '';
  try {
    await api(`/master/areas/${editing.value.id}`, { method: 'PATCH', body: { name: editing.value.name.trim(), is_active: editing.value.is_active } });
    await load(editing.value.lv.level);
    editOpen.value = false;
    notify.success(t('common.saved'));
  } catch (err) {
    editError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

load('PROVINCE');
</script>

<style scoped>
.places {
  padding: var(--sp-4);
}
.hint {
  font-size: var(--fs-xs);
  margin-bottom: var(--sp-3);
}
.cols {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--sp-3);
}
.col {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.col-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: var(--sp-2) var(--sp-3);
  border-bottom: 1px solid var(--c-border);
}
.col-title {
  font-weight: 600;
  color: var(--c-navy);
}
.count {
  font-size: var(--fs-xs);
}
.add-row {
  display: flex;
  gap: var(--sp-2);
  align-items: center;
  padding: var(--sp-2) var(--sp-3);
}
.col-list {
  max-height: 420px;
  overflow-y: auto;
  padding-top: 0;
}
.off :deep(.v-list-item-title) {
  color: var(--c-text-muted);
  text-decoration: line-through;
}
.row-edit {
  color: var(--c-text-muted);
}
@media (max-width: 599px) {
  .row-edit.v-btn {
    width: 40px;
    height: 40px;
  }
}
.empty {
  padding: var(--sp-3);
  font-size: var(--fs-sm);
}
@media (max-width: 900px) {
  .cols {
    grid-template-columns: 1fr;
  }
}
</style>
