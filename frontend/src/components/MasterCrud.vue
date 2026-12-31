<template>
  <div>
    <div class="filter-bar">
      <v-text-field v-model="search" :label="t('common.search')" prepend-inner-icon="mdi-magnify" density="compact" hide-details clearable class="grow" />
      <v-select v-for="f in filterFields" :key="f.key" v-model="list.filters[f.key]" :items="optionsOf(f)" :label="t(f.label)" density="compact" hide-details clearable />
      <v-select v-model="list.filters.active" :items="activeItems" :label="t('common.status')" density="compact" hide-details />
      <v-spacer />
      <v-btn v-if="canWrite && !headerAdd" color="primary" variant="flat" prepend-icon="mdi-plus" @click="edit(null)">{{ t('common.add') }}</v-btn>
    </div>
    <ErrorState v-if="list.error.value" :message="list.error.value" class="ma-4" @retry="list.load()" />

    <v-data-table-server
      v-model:page="list.page.value"
      :items-per-page="list.limit"
      :items-per-page-options="[list.limit]"
      :headers="headers" v-mobile-more="canWrite ? [] : [t('ux.more'), t('common.showLess')]"
      :items="list.rows.value"
      :items-length="list.total.value"
      :loading="list.loading.value"
      :class="['compact-cards', { 'row-click': canWrite }]"
      :row-props="({ item }) => (item.id === justSaved ? { class: 'row-new' } : {})"
      density="comfortable"
      v-key-rows
      @click:row="(_, { item }) => canWrite && edit(item)"
    >
      <template v-for="c in columns" :key="c.key" #[`item.${c.key}`]="{ item }">
        <!-- one rule for empty cells: a zero amount stays blank (blankZero), missing text shows a dash -->
        <span v-if="c.blankZero && !item[c.key]" />
        <span v-else-if="((c.format ? c.format(item, t) : item[c.key]) ?? '') === ''" class="text-muted cell-none" :aria-label="t('ux.none')">—</span>
        <span v-else-if="c.type === 'lak'" class="num">{{ kip(item[c.key]) }}</span>
        <!-- a phone number is a call link (drivers call from the list); the tap does not open the edit form -->
        <a v-else-if="c.type === 'phone'" :href="`tel:${item[c.key]}`" class="tel-link" @click.stop>{{ phoneText(item[c.key]) }}</a>
        <span v-else-if="c.type === 'bp'">{{ item[c.key] / 100 }}%</span>
        <!-- yes = green tick with a name for screen readers; no = a faint dash, so a blank cell is never ambiguous -->
        <v-icon v-else-if="c.type === 'bool' && item[c.key]" icon="mdi-check" size="18" color="success" :aria-label="t('ux.yes')" role="img" />
        <span v-else-if="c.type === 'bool'" class="text-muted" :aria-label="t('ux.no')">—</span>
        <span v-else-if="c.options">{{ labelOf(c, item[c.key]) }}</span>
        <!-- parts: names that must not break inside themselves ("ໄຊທານີ" cut to "ໄຊ / ທານີ"); lines break only between them -->
        <span v-else-if="c.parts"><template v-for="(part, i) in c.parts(item)" :key="i">{{ i ? ', ' : '' }}<span class="nobr">{{ part }}</span></template></span>
        <span v-else-if="c.format">{{ c.format(item, t) }}</span>
        <span v-else-if="c.type === 'int'" class="num">{{ item[c.key] }}</span>
        <!-- phoneSub: a small second fact beside the card title on phones (the desktop has its own column) -->
        <span v-else>{{ item[c.key] }}<span v-if="c.phoneSub && c.phoneSub(item)" class="text-muted phone-sub d-sm-none"> · {{ c.phoneSub(item) }}</span><span v-if="c.tabletSub && c.tabletSub(item, t)" class="text-muted tablet-sub">{{ c.tabletSub(item, t) }}</span></span>
      </template>
      <template #item.is_active="{ value }">
        <StatusChip v-if="!value" value="INACTIVE" />
      </template>
      <template #item.actions="{ item }">
        <span class="row-acts">
          <slot name="row-actions" :item="item" />
          <RowAction v-if="canWrite" :icon="ICON.edit" :tip="t('common.edit')" label-on-phone :labelled="labelledActions" @click="edit(item)" />
        </span>
      </template>
      <template #no-data>
        <EmptyState v-if="filtered" icon="mdi-magnify" :title="list.filters.q ? t('master.noMatchQ', { q: list.filters.q }) : t('master.noMatch')" :body="t('master.noMatchBody')">
          <v-btn variant="tonal" color="primary" class="mt-2" @click="clearFilters">{{ t('master.clearSearch') }}</v-btn>
        </EmptyState>
        <EmptyState v-else :icon="icon" :title="t('master.empty')" :body="canWrite ? t('master.emptyBody') : ''" />
      </template>
    </v-data-table-server>

    <v-dialog :fullscreen="xs" v-model="dialog" :max-width="dialogWidth" persistent>
      <v-card>
        <DialogHeader :title="`${editing ? t('common.edit') : t('common.add')} · ${title}`" :icon="icon || (editing ? ICON.edit : ICON.add)" :disabled="saving" @close="dialog = false" />
        <!-- Enter in a text box saves these short forms (not in a list picker, where Enter picks an item) -->
        <v-card-text class="pt-4" @keydown.enter="enterSave">
          <v-alert v-if="formError" type="error" density="compact" class="mb-3">{{ formError }}</v-alert>
          <div :key="formKey" class="grid-2">
            <template v-for="f in shownFields" :key="f.key">
              <div v-if="f.type === 'slot'" class="span-2">
                <slot :name="`field-${f.key}`" :form="form" :editing="editing" :check="check" />
              </div>
              <v-text-field
                v-else-if="f.readonly"
                :model-value="form[f.key]"
                :label="t(f.label)"
                :placeholder="t('master.autoCode')"
                persistent-placeholder
                readonly
                prepend-inner-icon="mdi-lock-outline"
                :class="['readonly-field', { 'span-2': f.wide }]"
              />
              <v-switch v-else-if="f.type === 'bool'" v-model="form[f.key]" :label="t(f.label)" :hint="f.hint ? t(f.hint) : ''" :persistent-hint="!!f.hint" :hide-details="!f.hint" color="primary" density="compact" class="span-2 mb-2" />
              <!-- kip amounts read "1,500,000" while typing, like every other money field -->
              <KipField
                v-else-if="f.type === 'lak'"
                v-model.number="form[f.key]"
                :label="label(f)"
                :suffix="t('common.kip')"
                :hint="f.hint ? t(f.hint) : ''"
                :persistent-hint="!!f.hint"
                :class="{ 'span-2': f.wide, 'has-hint': f.hint, 'mc-first': f.key === firstTyped }"
                :error-messages="check.msg(f.key)"
                :autofocus="f.key === firstTyped"
              />
              <!-- a choice that can no longer change: readable, with the reason under it -->
              <v-select
                v-else-if="f.options && lockReason(f)"
                :model-value="form[f.key]"
                :items="optionsOf(f)"
                :label="t(f.label)"
                readonly
                prepend-inner-icon="mdi-lock-outline"
                menu-icon=""
                :hint="lockReason(f)"
                persistent-hint
                :class="['readonly-field', 'has-hint', { 'span-2': f.wide }]"
              />
              <v-select v-else-if="f.options" v-model="form[f.key]" :items="optionsOf(f)" :label="label(f)" :disabled="f.createOnly && !!editing" :hint="f.hint ? t(f.hint) : ''" :persistent-hint="!!f.hint" :class="{ 'span-2': f.wide, 'has-hint': f.hint }" :error-messages="check.msg(f.key)" @update:model-value="f.onPick?.($event, form, editing)" />
              <v-text-field
                v-else
                v-model="form[f.key]"
                :type="['lak', 'int', 'bp'].includes(f.type) ? 'number' : f.type === 'phone' ? 'tel' : 'text'"
                :min="['lak', 'int', 'bp'].includes(f.type) ? 0 : undefined"
                :step="f.type === 'bp' ? 'any' : undefined"
                :label="label(f)"
                :suffix="f.type === 'lak' ? t('common.kip') : f.type === 'bp' ? '%' : ''"
                :hint="f.hint ? t(f.hint) : ''"
                :persistent-hint="!!f.hint"
                :class="{ 'span-2': f.wide, 'has-hint': f.hint, 'mc-first': f.key === firstTyped }"
                :error-messages="check.msg(f.key)"
                :autofocus="f.key === firstTyped"
              />
            </template>
            <v-btn v-if="moreFields.length" variant="text" size="small" class="span-2 more-toggle" :prepend-icon="moreShown ? 'mdi-chevron-up' : 'mdi-chevron-down'" @click="moreOpen = !moreOpen">{{ moreShown ? t('common.fewerFields') : t('common.moreFields') }}</v-btn>
          </div>
          <v-switch v-if="editing" v-model="form.is_active" :label="t('master.active')" color="primary" hide-details density="compact" />
        </v-card-text>
        <v-card-actions>
          <span v-if="formFields.some((f) => f.required)" class="req-note">{{ t('check.requiredNote') }}</span>
          <v-spacer />
          <v-btn variant="text" :disabled="saving" @click="dialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="ICON.save" :loading="saving" @click="check.submit(save)">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { mobileKeep } from '@/utils/mobileCards';
import { useFormCheck, need, wholeNumber, phoneNumber } from '@/composables/useFormCheck';
import ErrorState from '@/components/ErrorState.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useNotifyStore } from '@/stores/notify';
import { useList } from '@/composables/useList';
import { useApiError } from '@/composables/useApiError';
import EmptyState from '@/components/EmptyState.vue';
import StatusChip from '@/components/StatusChip.vue';
import { kip, phoneText } from '@/utils/format';
import DialogHeader from '@/components/DialogHeader.vue';
import { ICON } from '@/utils/icons';
import RowAction from '@/components/RowAction.vue';
import KipField from '@/components/KipField.vue';

// fields: [{ key, label, type: text|lak|int|bp|bool, options?: [{value,title}] | (t)=>[], required?, column?, filter?,
//           createOnly?, wide?, hint?, display? (table only, never sent), blankZero?, hidden? (sent, not drawn),
//           locked?(row, t) => why an option field cannot change any more (edit only), onPick?(value, form, row),
//           readonly? (shown in the form, never sent: system codes), format?(item, t) for the table cell,
//           type 'phone': optional phone number checked for digits,
//           rule?(value, form) => problem for a check of the parent's own (useFormCheck problem format),
//           type 'slot': the form shows the parent's #field-<key> slot with { form, editing, check },
//           showIf?(form) => drawn only when true (when adding, sent only then), more? => folded under "more details" until opened
//           (opened by itself when it holds a value or an error) }]
const props = defineProps({
  entity: { type: String, required: true },
  title: { type: String, required: true },
  icon: { type: String, default: 'mdi-database-outline' },
  fields: { type: Array, required: true },
  writePermission: { type: String, required: true },
  extraHeaders: { type: Array, default: () => [] },
  formExtras: { type: Array, default: () => [] },
  dialogWidth: { type: [Number, String], default: 560 },
  // The page header carries the Add button (a full page); panels inside settings keep it in the filter bar
  headerAdd: { type: Boolean, default: false },
  labelledActions: { type: Boolean, default: false }, // row buttons with words (pass the same to the row-actions slot)
  // columns a phone card keeps (default: the first two); the rest show on tap
  mobileKeys: { type: Array, default: null },
});
const emit = defineEmits(['saved']);
const { t } = useI18n();
const { xs } = useDisplay(); // data-entry dialogs fill a phone screen, like the sale and wash forms
const auth = useAuthStore();
const notify = useNotifyStore();
const toMessage = useApiError();

const canWrite = computed(() => auth.can(props.writePermission));
const filterFields = computed(() => props.fields.filter((f) => f.filter));
const columns = computed(() => props.fields.filter((f) => f.column));
const formFields = computed(() => props.fields.filter((f) => !f.display));
// hidden: sent but drawn by another field's slot; a createOnly slot is not shown when editing
const moreOpen = ref(false);
// the first field to type in gets the cursor when the form opens (the code is made by the system)
const firstTyped = computed(() => shownFields.value.find((f) => !f.readonly && !f.options && f.type !== 'slot' && f.type !== 'bool')?.key);
const moreFields = computed(() => formFields.value.filter((f) => f.more));
const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const moreShown = computed(() => moreOpen.value || moreFields.value.some((f) => filled(form.value[f.key]) || check.msg(f.key).length));
const shownFields = computed(() => formFields.value.filter((f) => !f.hidden
  && !(f.type === 'slot' && f.createOnly && editing.value)
  && (!f.showIf || f.showIf(form.value))
  && (!f.more || moreShown.value)));
const formKey = ref(0);
const list = useList(`/master/${props.entity}`, { q: '', active: 'true', ...Object.fromEntries(props.fields.filter((f) => f.filter).map((f) => [f.key, null])) });
onMounted(list.load);

// A search or filter that finds nothing is not "no data yet"
const filterKeys = props.fields.filter((f) => f.filter).map((f) => f.key);
const filtered = computed(() => !!list.filters.q || filterKeys.some((k) => list.filters[k] != null && list.filters[k] !== ''));
function clearFilters() {
  search.value = '';
  list.filters.q = '';
  filterKeys.forEach((k) => { list.filters[k] = null; });
}
// Debounce typing in the search box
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
// Phone cards keep the first two columns, the active mark and the buttons; tap shows the rest (or opens the edit form)
const headers = computed(() => mobileKeep([
  // `tabletHide`: a column left out between phone cards and a wide screen (tablets), where it squeezes the names
  ...columns.value.map((c) => ({ title: t(c.label), key: c.key, sortable: false, align: ['lak', 'int', 'bp'].includes(c.type) ? 'end' : 'start',
    ...(c.tabletHide ? { headerProps: { class: 'tablet-hide' }, cellProps: { class: 'tablet-hide' } } : {}) })),
  { title: '', key: 'is_active', sortable: false },
  ...props.extraHeaders,
  // icon buttons sit at the row end; edit is always the last one
  ...(canWrite.value && !props.extraHeaders.some((h) => h.key === 'actions') ? [{ title: '', key: 'actions', align: 'end', sortable: false }] : []),
], [...(props.mobileKeys || columns.value.slice(0, 2).map((c) => c.key)), 'is_active']));

const optionsOf = (f) => (typeof f.options === 'function' ? f.options(t) : f.options);
const lockReason = (f) => (editing.value && f.locked ? f.locked(editing.value, t) : '') || '';
const labelOf = (f, v) => optionsOf(f).find((o) => o.value === v)?.title ?? v;
const label = (f) => `${t(f.label)}${f.required ? ' *' : ''}`;

const dialog = ref(false);
const justSaved = ref(null);
// the first field to type in gets the cursor once the dialog has settled (the autofocus attribute alone was lost
// in some dialogs, e.g. the customer form)
watch(dialog, (open) => {
  if (open) setTimeout(() => document.querySelector('.v-overlay--active .mc-first input')?.focus(), 350);
});
const editing = ref(null);
const form = ref({});
const saving = ref(false);
const formError = ref('');

// Required fields, and numbers that must be whole and not negative
const check = useFormCheck(() => Object.fromEntries(formFields.value
  .filter((f) => !f.readonly && (f.rule || !['slot', 'bool'].includes(f.type)) && !(f.createOnly && editing.value))
  .map((f) => {
    const v = form.value[f.key];
    if (f.rule) return [f.key, (f.required && need(v)) || f.rule(v, form.value)];
    if (f.type === 'phone') return [f.key, (f.required && need(v)) || phoneNumber(v)];
    if (['lak', 'int'].includes(f.type)) return [f.key, wholeNumber(v, { min: 0, required: !!f.required })];
    if (f.type === 'bp') {
      if (v === null || v === undefined || String(v).trim() === '') return [f.key, f.required && 'required'];
      const n = Number(v);
      return [f.key, !Number.isFinite(n) || n < 0 || n > 100 ? 'percent' : false];
    }
    return [f.key, f.required && need(v)];
  })));

function edit(row) {
  editing.value = row;
  formError.value = '';
  check.reset();
  const next = {};
  for (const f of formFields.value) {
    const v = row ? row[f.key] : f.default;
    next[f.key] = f.type === 'bp' && v !== null && v !== undefined ? v / 100 : v ?? (f.type === 'bool' ? false : null);
  }
  next.is_active = row ? row.is_active : true;
  // Extra row values a slot field may need (e.g. a customer's district for the place picker)
  for (const k of props.formExtras) next[k] = row ? row[k] ?? null : null;
  form.value = next;
  moreOpen.value = false;
  formKey.value += 1;
  dialog.value = true;
}

// Number inputs come back as strings; send integers, and percentages as basis points
function payload() {
  const out = {};
  for (const f of formFields.value) {
    if ((f.createOnly && editing.value) || f.readonly) continue;
    if (!editing.value && f.showIf && !f.showIf(form.value)) continue;
    let v = form.value[f.key];
    if (v === '' || v === undefined) v = null;
    if (v !== null && ['lak', 'int'].includes(f.type)) v = Number(v);
    if (v !== null && f.type === 'bp') v = Math.round(Number(v) * 100);
    if (typeof v === 'string') v = v.trim();
    if (editing.value || v !== null) out[f.key] = v;
  }
  if (editing.value) out.is_active = form.value.is_active;
  return out;
}

function enterSave(e) {
  const el = e.target;
  if (saving.value || e.isComposing || el.tagName !== 'INPUT' || el.closest('.v-select, .v-autocomplete, .v-combobox')) return;
  e.preventDefault();
  check.submit(save);
}

async function save() {
  saving.value = true;
  formError.value = '';
  try {
    const body = payload();
    const row = editing.value
      ? await api(`/master/${props.entity}/${editing.value.id}`, { method: 'PATCH', body })
      : await api(`/master/${props.entity}`, { method: 'POST', body });
    dialog.value = false;
    // the toast names what was saved (the new code is made by the system, so it is news to the user)
    const name = [row?.code || row?.plate_no, row?.name || row?.nickname].filter(Boolean).join(' · ');
    notify.success(name ? t('common.savedNamed', { name }) : t('common.saved'));
    emit('saved', row);
    const added = !editing.value && row?.id;
    await list.load();
    if (added) {
      // a new row may sort onto a later page: show it at the top of this page for now, tinted for a few seconds
      if (!list.rows.value.some((r) => r.id === row.id)) list.rows.value = [row, ...list.rows.value];
      justSaved.value = row.id;
      setTimeout(() => { if (justSaved.value === row.id) justSaved.value = null; }, 5000);
    }
  } catch (err) {
    check.fromServer(err);
    formError.value = toMessage(err);
  } finally {
    saving.value = false;
  }
}

defineExpose({ reload: list.load, add: () => edit(null), edit, filters: list.filters });
</script>

<style scoped>
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--sp-3);
}
.span-2 {
  grid-column: span 2;
}
.has-hint {
  margin-bottom: var(--sp-2);
}
.readonly-field :deep(.v-field) {
  background: var(--c-bg);
}
@media (max-width: 600px) {
  .grid-2 {
    grid-template-columns: 1fr;
  }
  .span-2 {
    grid-column: auto;
  }
}
</style>
