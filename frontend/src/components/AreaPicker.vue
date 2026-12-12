<template>
  <div class="area-picker">
    <div v-for="lv in levels" :key="lv.level" class="area-cell">
      <v-select
        v-model="picked[lv.level]"
        :items="options[lv.level]"
        item-title="name"
        item-value="id"
        :label="t(lv.label)"
        :disabled="lv.parent && !picked[lv.parent]"
        :loading="loading[lv.level]"
        :no-data-text="t('places.none')"
        clearable
        hide-details="auto"
        @update:model-value="changed(lv.level)"
      />
      <v-btn
        v-if="canAdd"
        icon="mdi-plus"
        size="small"
        variant="text"
        :disabled="lv.parent && !picked[lv.parent]"
        :aria-label="t('places.add', { what: t(lv.label) })"
        :title="t('places.add', { what: t(lv.label) })"
        @click="startAdd(lv)"
      />
    </div>

    <v-dialog v-model="adding" max-width="400">
      <v-card v-if="addLevel">
        <DialogHeader :title="t('places.add', { what: t(addLevel.label) })" :icon="ICON.place" @close="adding = false" />
        <v-card-text class="pt-4">
          <p v-if="addParentName" class="text-muted mb-3">{{ t('places.inside', { name: addParentName }) }}</p>
          <v-alert v-if="addError" type="error" density="compact" class="mb-3">{{ addError }}</v-alert>
          <v-text-field v-model="addName" :label="`${t('master.name')} *`" autofocus :error-messages="addCheck.msg('name')" @keyup.enter="addCheck.submit(saveAdd)" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="addSaving" @click="adding = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="addSaving" @click="addCheck.submit(saveAdd)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { useFormCheck, need } from '@/composables/useFormCheck';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useApiError } from '@/composables/useApiError';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';

// Province > district > village. v-model is the village id; picking a district lists only its villages.
// provinceId / districtId seed the upper selects when an existing customer is opened.
const props = defineProps({
  modelValue: { type: Number, default: null },
  provinceId: { type: Number, default: null },
  districtId: { type: Number, default: null },
});
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();
const auth = useAuthStore();
const toMessage = useApiError();
const canAdd = computed(() => auth.can('customers.manage'));

const levels = [
  { level: 'PROVINCE', label: 'places.province', parent: null },
  { level: 'DISTRICT', label: 'places.district', parent: 'PROVINCE' },
  { level: 'VILLAGE', label: 'places.village', parent: 'DISTRICT' },
];
const child = { PROVINCE: 'DISTRICT', DISTRICT: 'VILLAGE', VILLAGE: null };
const picked = reactive({ PROVINCE: null, DISTRICT: null, VILLAGE: null });
const options = reactive({ PROVINCE: [], DISTRICT: [], VILLAGE: [] });
const loading = reactive({ PROVINCE: false, DISTRICT: false, VILLAGE: false });

async function load(level) {
  const parent = levels.find((l) => l.level === level).parent;
  if (parent && !picked[parent]) {
    options[level] = [];
    return;
  }
  loading[level] = true;
  try {
    const q = parent ? `&parent_id=${picked[parent]}` : '';
    options[level] = (await api(`/master/areas?level=${level}&limit=200${q}`)).data;
  } finally {
    loading[level] = false;
  }
}

// A higher level changed: clear and reload everything below it
async function changed(level) {
  for (let next = child[level]; next; next = child[next]) {
    picked[next] = null;
    options[next] = [];
  }
  if (child[level]) await load(child[level]);
  emit('update:modelValue', picked.VILLAGE);
  remember();
}

// New customers are mostly from the same district: the last province and district picked here are offered again
const LAST_KEY = 'area.last';
function remember() {
  if (picked.PROVINCE) localStorage.setItem(LAST_KEY, JSON.stringify({ province: picked.PROVINCE, district: picked.DISTRICT }));
}
function lastArea() {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) || 'null') || {};
  } catch {
    return {};
  }
}

async function seed() {
  const fresh = !props.provinceId && !props.districtId && !props.modelValue; // a new customer: start where the last one was
  const last = fresh ? lastArea() : {};
  picked.PROVINCE = fresh ? last.province ?? null : props.provinceId;
  picked.DISTRICT = fresh ? last.district ?? null : props.districtId;
  picked.VILLAGE = props.modelValue;
  await Promise.all(levels.map((l) => load(l.level)));
  // a remembered place that was removed since: drop it rather than show an id
  if (fresh && picked.PROVINCE && !options.PROVINCE.some((x) => x.id === picked.PROVINCE)) { picked.PROVINCE = null; picked.DISTRICT = null; options.DISTRICT = []; options.VILLAGE = []; }
  if (fresh && picked.DISTRICT && !options.DISTRICT.some((x) => x.id === picked.DISTRICT)) { picked.DISTRICT = null; options.VILLAGE = []; }
  // only one province or one district to choose from: take it
  if (fresh) {
    for (const level of ['PROVINCE', 'DISTRICT']) {
      if (!picked[level] && options[level].length === 1) {
        picked[level] = options[level][0].id;
        if (child[level]) await load(child[level]);
      }
    }
  }
}
seed();
watch(() => [props.provinceId, props.districtId], seed);

const adding = ref(false);
const addLevel = ref(null);
const addName = ref('');
const addError = ref('');
const addSaving = ref(false);
const addParentName = computed(() => {
  const parent = addLevel.value?.parent;
  return parent ? options[parent].find((x) => x.id === picked[parent])?.name : '';
});

function startAdd(lv) {
  addLevel.value = lv;
  addName.value = '';
  addError.value = '';
  addCheck.reset();
  adding.value = true;
}

const addCheck = useFormCheck(() => ({ name: need(addName.value) }));

async function saveAdd() {
  if (!addName.value.trim() || addSaving.value) return;
  addSaving.value = true;
  addError.value = '';
  const lv = addLevel.value;
  try {
    const row = await api('/master/areas', { method: 'POST', body: { level: lv.level, name: addName.value.trim(), parent_id: lv.parent ? picked[lv.parent] : undefined } });
    await load(lv.level);
    picked[lv.level] = row.id;
    await changed(lv.level);
    adding.value = false;
  } catch (err) {
    addError.value = toMessage(err);
  } finally {
    addSaving.value = false;
  }
}
</script>

<style scoped>
.area-picker {
  display: grid;
  /* three across only when each select has room for a full name such as "ນະຄອນຫຼວງວຽງຈັນ" (was cut in the customer form) */
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--sp-3);
  margin-bottom: var(--sp-5);
}
.area-cell {
  display: flex;
  align-items: center;
  gap: var(--sp-1);
  min-width: 0;
}
.area-cell :deep(.v-input) {
  min-width: 0;
}
@media (max-width: 600px) {
  .area-picker {
    grid-template-columns: 1fr;
  }
}
</style>
