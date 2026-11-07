<template>
  <v-dialog :model-value="modelValue" max-width="880" scrollable persistent @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('import.title')" :icon="ICON.upload" :disabled="busy" @close="close" />
      <v-card-text>
        <ol class="steps">
          <li>
            <span>{{ t('import.step1') }}</span>
            <v-btn variant="outlined" size="small" :prepend-icon="ICON.download" :loading="makingTemplate" @click="template">{{ t('import.template') }}</v-btn>
          </li>
          <li>{{ t('import.step2') }}</li>
          <li>{{ t('import.step3') }}</li>
        </ol>

        <v-file-input
          :key="fileKey"
          accept=".xlsx"
          :label="t('import.chooseFile')"
          :hint="t('import.fileHint')"
          persistent-hint
          prepend-icon=""
          prepend-inner-icon="mdi-file-excel-outline"
          :disabled="busy"
          @update:model-value="pick"
        />

        <v-progress-linear v-if="busy" indeterminate color="primary" class="mt-3" />
        <v-alert v-if="error" type="error" density="compact" class="mt-3">{{ error }}</v-alert>
        <v-alert v-if="unknown.length" type="warning" density="compact" class="mt-3">{{ t('import.unknownCols', { cols: unknown.join(', ') }) }}</v-alert>

        <template v-if="result">
          <div class="summary">
            <span>{{ t('import.total', { n: result.total }) }}</span>
            <v-chip size="small" color="success" variant="tonal" label>{{ t('import.valid', { n: result.valid }) }}</v-chip>
            <v-chip v-if="result.invalid" size="small" color="error" variant="tonal" label>{{ t('import.invalid', { n: result.invalid }) }}</v-chip>
          </div>
          <p v-if="result.invalid" class="text-error fix">{{ t('import.fixAndRetry') }}</p>
          <v-table density="compact" fixed-header height="320">
            <thead>
              <tr>
                <th class="num">{{ t('import.line') }}</th>
                <th>{{ t('import.col.name') }}</th>
                <th>{{ t('common.status') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in ordered" :key="r.line">
                <td class="num text-muted">{{ r.line }}</td>
                <td>{{ r.name }}</td>
                <td>
                  <span v-if="!r.errors.length" class="ok"><v-icon icon="mdi-check" size="16" /> {{ t('import.ok') }}</span>
                  <span v-for="(e, i) in r.errors" v-else :key="i" class="err">{{ errorText(e) }}</span>
                </td>
              </tr>
            </tbody>
          </v-table>
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="busy" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.upload" :loading="saving" :disabled="!result || !!result.invalid || busy" @click="save">
          {{ result ? t('import.confirm', { n: result.valid }) : t('import.button') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
// Customers from an Excel file: download the template, fill it, choose it. Every row is checked by the
// server first and listed with its line number; saving is allowed only when no row has an error.
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, ApiError } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { clearLookups } from '@/composables/useLookups';
import { downloadXlsx, readXlsx } from '@/utils/excel';
import { COLUMNS, FIELD_COLUMN, headerIndex, makeParser } from './importColumns';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';

const MAX_ROWS = 2000;
const props = defineProps({ modelValue: { type: Boolean, default: false } });
const emit = defineEmits(['update:modelValue', 'done']);
const { t } = useI18n();
const notify = useNotifyStore();
const toMessage = useApiError();

const rows = ref([]);
const result = ref(null);
const error = ref('');
const unknown = ref([]);
const reading = ref(false);
const saving = ref(false);
const makingTemplate = ref(false);
const fileKey = ref(0);
const busy = computed(() => reading.value || saving.value);
const ordered = computed(() => (result.value ? [...result.value.rows].sort((a, b) => (b.errors.length ? 1 : 0) - (a.errors.length ? 1 : 0) || a.line - b.line) : []));

function reset() {
  rows.value = [];
  result.value = null;
  error.value = '';
  unknown.value = [];
  fileKey.value += 1;
}
function close() {
  if (busy.value) return;
  reset();
  emit('update:modelValue', false);
}

async function template() {
  makingTemplate.value = true;
  try {
    await downloadXlsx(t('import.fileName'), [
      { name: t('import.sheetData'), rows: [COLUMNS.map((c) => `${t(`import.col.${c.key}`)}${c.required ? ' *' : ''}`)] },
      { name: t('import.sheetHelp'), rows: [[t('import.helpColumn'), t('import.helpMeaning')], ...COLUMNS.map((c) => [t(`import.col.${c.key}`), t(`import.hint.${c.key}`)])], widths: [22, 90] },
    ]);
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    makingTemplate.value = false;
  }
}

async function pick(value) {
  const file = Array.isArray(value) ? value[0] : value;
  rows.value = [];
  result.value = null;
  error.value = '';
  unknown.value = [];
  if (!file) return;
  reading.value = true;
  try {
    const sheet = await readXlsx(file);
    if (!sheet.length) throw new Error(t('import.empty'));
    const index = headerIndex();
    const header = sheet[0].cells;
    const cols = header.map((h) => index.get(String(h ?? '').replace(/\*/g, '').trim().toLowerCase().replace(/\s+/g, ' ')) || null);
    unknown.value = header.filter((h, i) => !cols[i] && h !== null && String(h).trim() !== '').map(String);
    if (!cols.includes('name')) throw new Error(t('import.noName'));
    const parse = makeParser();
    const list = sheet.slice(1)
      .filter((r) => r.cells.some((c) => c !== null && String(c).trim() !== ''))
      .map((r) => parse(r.cells, cols, r.number));
    if (!list.length) throw new Error(t('import.empty'));
    if (list.length > MAX_ROWS) throw new Error(t('import.tooMany', { n: MAX_ROWS }));
    rows.value = list;
    result.value = await api('/customers/import', { method: 'POST', body: { rows: list, dry_run: true } });
  } catch (err) {
    error.value = err instanceof ApiError ? toMessage(err) : err.message || t('import.readError');
  } finally {
    reading.value = false;
  }
}

function errorText(e) {
  if (e.code !== 'INVALID') return t(`import.err.${e.code}`);
  const col = FIELD_COLUMN[e.field] || e.field;
  return COLUMNS.some((c) => c.key === col) ? t('import.err.INVALID', { col: t(`import.col.${col}`) }) : e.message;
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const out = await api('/customers/import', { method: 'POST', body: { rows: rows.value } });
    clearLookups();
    notify.success(t('import.done', { n: out.total }));
    emit('done');
    saving.value = false;
    close();
  } catch (err) {
    error.value = toMessage(err);
    if (err.details?.rows) result.value = { ...result.value, invalid: err.details.rows.length, rows: err.details.rows };
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.steps {
  margin: 0 0 var(--sp-4);
  padding-left: var(--sp-5);
  display: grid;
  gap: var(--sp-2);
  color: var(--c-text-muted);
}
.steps li span {
  margin-right: var(--sp-3);
}
.summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin: var(--sp-4) 0 var(--sp-2);
  font-weight: 600;
}
.fix {
  font-size: var(--fs-xs);
  margin-bottom: var(--sp-2);
}
.ok {
  color: var(--c-success);
}
.err {
  display: block;
  color: var(--c-error);
}
</style>
