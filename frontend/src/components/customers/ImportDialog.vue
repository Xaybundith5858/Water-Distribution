<template>
  <v-dialog :model-value="modelValue" max-width="880" scrollable persistent @update:model-value="close">
    <v-card>
      <DialogHeader :title="t('import.title')" :icon="ICON.upload" :disabled="busy" @close="close" />
      <v-tabs v-model="tab" density="compact" color="primary" class="px-4">
        <v-tab value="file" :disabled="busy">{{ t('import.tabFile') }}</v-tab>
        <v-tab value="history" :disabled="busy">{{ t('import.tabHistory') }}</v-tab>
      </v-tabs>
      <v-divider />

      <v-card-text v-if="tab === 'file'">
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
            <v-chip v-if="result.warned" size="small" color="warning" variant="tonal" label>{{ t('import.warned', { n: result.warned }) }}</v-chip>
          </div>
          <p v-if="result.invalid" class="text-error fix">{{ t('import.fixAndRetry') }}</p>
          <p v-else-if="result.warned" class="text-warning fix">{{ t('import.checkWarnings') }}</p>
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
                  <span v-for="(e, i) in r.errors" :key="`e${i}`" class="err">{{ errorText(e) }}</span>
                  <span v-for="(w, i) in r.warnings || []" :key="`w${i}`" class="warn"><v-icon icon="mdi-alert-outline" size="14" /> {{ noticeText(w) }}</span>
                  <span v-if="!r.errors.length && !(r.warnings || []).length" class="ok"><v-icon icon="mdi-check" size="16" /> {{ t('import.ok') }}</span>
                </td>
              </tr>
            </tbody>
          </v-table>
        </template>
      </v-card-text>

      <v-card-text v-else>
        <p class="text-muted fix">{{ t('import.historyHint') }}</p>
        <v-alert v-if="historyError" type="error" density="compact" class="mb-3">{{ historyError }}</v-alert>
        <v-progress-linear v-if="historyLoading" indeterminate color="primary" />
        <v-table v-if="history.length" density="compact">
          <thead>
            <tr>
              <th>{{ t('common.date') }}</th>
              <th>{{ t('import.file') }}</th>
              <th class="num">{{ t('import.customersN') }}</th>
              <th>{{ t('common.status') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in history" :key="b.id">
              <td class="nowrap">{{ shortDateTime(b.createdAt || b.created_at) }}<div class="text-muted sub">{{ b.creator?.username }}</div></td>
              <td>{{ b.file_name || '—' }}</td>
              <td class="num">{{ b.customers }}</td>
              <td>
                <StatusChip :value="b.status === 'UNDONE' ? 'VOID' : 'ACTIVE'" />
                <div v-if="b.status === 'UNDONE'" class="text-muted sub">{{ b.undo_reason }}</div>
                <div v-else-if="b.in_use" class="text-muted sub">{{ t('import.inUse', { n: b.in_use }) }}</div>
              </td>
              <td class="actions">
                <v-btn v-if="b.can_undo" size="small" variant="text" color="error" :prepend-icon="ICON.void" @click="undoFor = b">{{ t('import.undo') }}</v-btn>
              </td>
            </tr>
          </tbody>
        </v-table>
        <p v-else-if="!historyLoading && !historyError" class="text-muted">{{ t('import.noHistory') }}</p>
      </v-card-text>

      <v-card-actions v-if="tab === 'file'">
        <v-spacer />
        <v-btn variant="text" :disabled="busy" @click="close">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="ICON.upload" :loading="saving" :disabled="!result || !!result.invalid || busy" @click="save">
          {{ result ? t('import.confirm', { n: result.valid }) : t('import.button') }}
        </v-btn>
      </v-card-actions>
    </v-card>
    <VoidDialog v-model="undoOpen" :title="t('import.undoTitle', { n: undoFor?.customers ?? 0 })" :action="undo" @done="undone" />
  </v-dialog>
</template>

<script setup>
// Customers from an Excel file: download the template, fill it, choose it. Every row is checked by the
// server first and listed with its line number; saving is allowed only when no row has an error.
// A shared name only warns. History lists each import; one imported by mistake can be undone while its
// customers have no documents yet (they are deactivated, not deleted).
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, ApiError } from '@/api/http';
import { useNotifyStore } from '@/stores/notify';
import { useApiError } from '@/composables/useApiError';
import { clearLookups } from '@/composables/useLookups';
import { downloadXlsx, readXlsx } from '@/utils/excel';
import { shortDateTime } from '@/utils/format';
import { COLUMNS, FIELD_COLUMN, headerIndex, makeParser } from './importColumns';
import DialogHeader from '@/components/DialogHeader.vue';
import StatusChip from '@/components/StatusChip.vue';
import VoidDialog from '@/components/VoidDialog.vue';
import { ICON } from '@/utils/icons';

const MAX_ROWS = 2000;
const props = defineProps({ modelValue: { type: Boolean, default: false } });
const emit = defineEmits(['update:modelValue', 'done']);
const { t } = useI18n();
const notify = useNotifyStore();
const toMessage = useApiError();

const tab = ref('file');
const rows = ref([]);
const fileName = ref(null);
const result = ref(null);
const error = ref('');
const unknown = ref([]);
const reading = ref(false);
const saving = ref(false);
const makingTemplate = ref(false);
const fileKey = ref(0);
const busy = computed(() => reading.value || saving.value);
// errors first, then warnings, then the rest, each by line
const rank = (r) => (r.errors.length ? 0 : (r.warnings || []).length ? 1 : 2);
const ordered = computed(() => (result.value ? [...result.value.rows].sort((a, b) => rank(a) - rank(b) || a.line - b.line) : []));

function reset() {
  rows.value = [];
  fileName.value = null;
  result.value = null;
  error.value = '';
  unknown.value = [];
  fileKey.value += 1;
  tab.value = 'file';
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
  fileName.value = file ? file.name : null;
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

// Errors and warnings may carry the existing customer codes or the other lines of the file
const extra = (x) => ({ codes: (x.codes || []).join(', '), lines: (x.lines || []).join(', ') });
function errorText(e) {
  if (e.code !== 'INVALID') return t(`import.err.${e.code}`, extra(e));
  const col = FIELD_COLUMN[e.field] || e.field;
  return COLUMNS.some((c) => c.key === col) ? t('import.err.INVALID', { col: t(`import.col.${col}`) }) : e.message;
}
const noticeText = (w) => t(`import.warn.${w.code}`, extra(w));

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const out = await api('/customers/import', { method: 'POST', body: { rows: rows.value, file_name: fileName.value } });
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

// History and undo
const history = ref([]);
const historyLoading = ref(false);
const historyError = ref('');
const undoFor = ref(null);
const undoOpen = computed({ get: () => !!undoFor.value, set: (v) => { if (!v) undoFor.value = null; } });
async function loadHistory() {
  historyLoading.value = true;
  historyError.value = '';
  try {
    history.value = (await api('/customers/import-batches')).data;
  } catch (err) {
    historyError.value = toMessage(err);
  } finally {
    historyLoading.value = false;
  }
}
watch(tab, (v) => { if (v === 'history') loadHistory(); });
const undo = async (reason) => (await api(`/customers/import-batches/${undoFor.value.id}/undo`, { method: 'POST', body: { reason } })).data;
function undone(list) {
  history.value = list;
  clearLookups();
  notify.success(t('import.undone'));
  emit('done');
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
.warn {
  display: block;
  color: var(--c-warning);
}
.sub {
  font-size: var(--fs-xs);
}
.actions {
  text-align: right;
}
</style>
