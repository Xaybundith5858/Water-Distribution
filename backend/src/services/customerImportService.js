// Customers from a spreadsheet. The screen reads the file and sends plain rows; every row is checked
// here first. dry_run returns the check only. A real import saves all rows in one transaction, or none
// when any row has an error, so a file is never half imported.
// - errors block: missing/invalid values, unknown village, a phone already used (phones tell people apart)
// - warnings do not block: the same name (people share names), shown with the existing codes
// Each import is one batch; a batch whose customers have no documents yet can be undone (deactivated).
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const { phoneKey } = require('../utils/phone');
const masterService = require('./masterService');
const tankService = require('./tankService');
const audit = require('./auditService');

const MAX_ROWS = 2000;
const key = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

// Villages by name, with their district, to turn "village (district)" text into village_id
async function villageIndex() {
  const villages = await m.Area.findAll({
    where: { level: 'VILLAGE', is_active: true },
    include: [{ model: m.Area, as: 'parent', attributes: ['id', 'name'] }],
    attributes: ['id', 'name'],
  });
  const byName = new Map();
  for (const x of villages) {
    const list = byName.get(key(x.name)) || [];
    list.push({ id: x.id, district: x.parent ? x.parent.name : '' });
    byName.set(key(x.name), list);
  }
  return byName;
}

function placeOf(row, villages) {
  if (v.missing(row.village)) return { id: null };
  const list = villages.get(key(row.village)) || [];
  const inDistrict = v.missing(row.district) ? list : list.filter((x) => key(x.district) === key(row.district));
  if (!inDistrict.length) return { error: 'VILLAGE_NOT_FOUND' };
  if (inDistrict.length > 1) return { error: 'VILLAGE_AMBIGUOUS' };
  return { id: inDistrict[0].id };
}

// The body one customer create would take, from a row as the screen sends it
const bodyOf = (row, villageId) => ({
  name: row.name,
  category: row.category,
  phone: row.phone,
  address: row.address,
  village_id: villageId,
  delivery_seq: row.delivery_seq,
  bonus_bp: row.bonus_bp,
  deposit_required: row.deposit_required,
  note: row.note,
  opening_tanks: row.opening_tanks,
  opening_deposit: row.opening_deposit,
});

const push = (map, k, val) => {
  if (!k) return;
  const list = map.get(k) || [];
  list.push(val);
  map.set(k, list);
};

async function check(rows) {
  const villages = await villageIndex();
  // Only active customers count: an undone batch can be imported again once fixed
  const existing = await m.Customer.findAll({ where: { is_active: true }, attributes: ['code', 'name', 'phone', 'village_id'] });
  const names = new Map();
  const phones = new Map();
  for (const c of existing) {
    push(names, key(c.name), c);
    push(phones, phoneKey(c.phone), c);
  }
  const fileNames = new Map();
  const filePhones = new Map();
  const checked = rows.map((raw, i) => {
    const row = raw && typeof raw === 'object' ? raw : {};
    const line = Number.isInteger(row.line) ? row.line : i + 2;
    const errors = [];
    const warnings = [];
    const place = placeOf(row, villages);
    if (place.error) errors.push({ code: place.error });
    const body = bodyOf(row, place.id ?? null);
    try {
      masterService.ENTITIES.customers.fields(body, false);
      v.int(body.opening_tanks, 'opening_tanks', { optional: true, min: 0, max: 100000 });
      v.lak(body.opening_deposit, 'opening_deposit', { optional: true });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      errors.push({ code: 'INVALID', field: err.details?.field, message: err.message });
    }
    if (row.category === 'AGENT' && (Number(row.opening_tanks) > 0 || Number(row.opening_deposit) > 0)) errors.push({ code: 'AGENT_TANKS' });
    const p = phoneKey(row.phone);
    const samePhone = phones.get(p);
    if (samePhone) errors.push({ code: 'PHONE_EXISTS', codes: samePhone.map((c) => c.code) });
    const n = key(row.name);
    const sameName = names.get(n);
    if (sameName) {
      const village = place.id ? sameName.filter((c) => c.village_id === place.id) : [];
      warnings.push(village.length
        ? { code: 'NAME_IN_VILLAGE', codes: village.map((c) => c.code) }
        : { code: 'NAME_EXISTS', codes: sameName.map((c) => c.code) });
    }
    push(fileNames, n, line);
    push(filePhones, p, line);
    return { line, name: row.name ?? null, errors, warnings, body, n, p };
  });
  // Rows of the same file: a phone twice is an error, a name twice a warning
  for (const r of checked) {
    const phoneLines = (filePhones.get(r.p) || []).filter((l) => l !== r.line);
    if (r.p && phoneLines.length && !r.errors.some((e) => e.code === 'PHONE_EXISTS')) r.errors.push({ code: 'PHONE_TWICE', lines: phoneLines });
    const nameLines = (fileNames.get(r.n) || []).filter((l) => l !== r.line);
    if (r.n && nameLines.length) r.warnings.push({ code: 'NAME_TWICE', lines: nameLines });
  }
  return checked;
}

async function run(input, ctx) {
  input = input || {};
  const rows = v.arr(input.rows, 'rows', { min: 1, max: MAX_ROWS });
  const fileName = v.str(input.file_name, 'file_name', { optional: true, max: 255 });
  const dryRun = input.dry_run === true;
  const checked = await check(rows);
  const bad = checked.filter((r) => r.errors.length).length;
  const warned = checked.filter((r) => r.warnings.length).length;
  const report = checked.map(({ line, name, errors, warnings }) => ({ line, name, errors, warnings }));
  const totals = { total: checked.length, valid: checked.length - bad, invalid: bad, warned };
  if (dryRun) return { dry_run: true, ...totals, rows: report };
  if (bad) throw AppError.badRequest(`${bad} row(s) have errors`, { rows: report.filter((r) => r.errors.length) });
  const out = await m.sequelize.transaction(async (t) => {
    const batch = await m.ImportBatch.create({ kind: 'CUSTOMERS', file_name: fileName, row_count: checked.length, created_by: ctx.user.id }, { transaction: t });
    const codes = [];
    for (const r of checked) {
      const row = await masterService.createIn(t, 'customers', r.body, ctx);
      await row.update({ import_batch_id: batch.id }, { transaction: t });
      codes.push(row.code);
    }
    await audit.log(ctx, { action: 'IMPORT', table: 'import_batches', recordId: batch.id, after: { file_name: fileName, rows: codes.length, codes } }, t);
    return { batchId: batch.id, codes };
  });
  return { dry_run: false, batch_id: out.batchId, ...totals, codes: out.codes, rows: report };
}

// Customers of these ids that already have documents (bills, payments, stops, bonus, debts, tank moves
// other than the opening count): a batch with any of them can no longer be undone
async function customersInUse(ids, t) {
  if (!ids.length) return new Set();
  const where = { customer_id: { [Op.in]: ids } };
  const opt = { where, attributes: ['customer_id'], group: ['customer_id'], raw: true, transaction: t };
  const lists = await Promise.all([
    m.Sale.findAll(opt), m.Payment.findAll(opt), m.DeliveryStop.findAll(opt), m.BonusPeriod.findAll(opt), m.Debt.findAll(opt),
    m.TankMovement.findAll({ ...opt, where: { ...where, [Op.or]: [{ type: { [Op.ne]: 'ADJUST' } }, { sale_id: { [Op.ne]: null } }] } }),
  ]);
  return new Set(lists.flat().map((x) => x.customer_id));
}

async function batches() {
  const list = await m.ImportBatch.findAll({
    where: { kind: 'CUSTOMERS' },
    include: [{ model: m.User, as: 'creator', attributes: ['id', 'username'] }],
    order: [['id', 'DESC']],
    limit: 30,
  });
  const customers = await m.Customer.findAll({ where: { import_batch_id: { [Op.in]: list.map((b) => b.id) } }, attributes: ['id', 'import_batch_id'] });
  const used = await customersInUse(customers.map((c) => c.id));
  return list.map((b) => {
    const mine = customers.filter((c) => c.import_batch_id === b.id);
    const inUse = mine.filter((c) => used.has(c.id)).length;
    return { ...b.get({ plain: true }), customers: mine.length, in_use: inUse, can_undo: b.status === 'ACTIVE' && inUse === 0 };
  });
}

async function undo(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason', { max: 255 });
  await m.sequelize.transaction(async (t) => {
    const batch = await m.ImportBatch.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!batch) throw AppError.notFound();
    if (batch.status !== 'ACTIVE') throw AppError.conflict('This import was already undone', { code: 'ALREADY_UNDONE' });
    const customers = await m.Customer.findAll({ where: { import_batch_id: batch.id }, transaction: t, lock: t.LOCK.UPDATE });
    const used = await customersInUse(customers.map((c) => c.id), t);
    if (used.size) {
      throw AppError.conflict('Some customers of this import already have documents', { code: 'BATCH_IN_USE', codes: customers.filter((c) => used.has(c.id)).map((c) => c.code) });
    }
    for (const c of customers) {
      // the opening tanks go back to 0 so the plant's tank count stays right
      if (c.tanks_held || c.deposit_balance) await tankService.setCounts(t, c, 0, 0, `ຍົກເລີກການນຳເຂົ້າ #${batch.id}`, ctx);
      await c.update({ is_active: false }, { transaction: t });
    }
    const before = batch.get({ plain: true });
    await batch.update({ status: 'UNDONE', undo_reason: reason, undone_at: new Date(), undone_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'IMPORT_UNDO', table: 'import_batches', recordId: batch.id, before, after: { status: 'UNDONE', reason, customers: customers.map((c) => c.code) } }, t);
  });
  return batches();
}

// Active customers that may be the same person: one phone number, or one name in one village
async function duplicates() {
  const rows = await m.Customer.findAll({
    where: { is_active: true },
    attributes: ['id', 'code', 'name', 'category', 'phone', 'village_id', 'balance_due', 'tanks_held'],
    include: [{ model: m.Area, as: 'villageArea', attributes: ['id', 'name'] }],
    order: [['code', 'ASC']],
  });
  const plain = (c) => ({ id: c.id, code: c.code, name: c.name, category: c.category, phone: c.phone, village: c.villageArea?.name ?? null, balance_due: c.balance_due, tanks_held: c.tanks_held });
  const byPhone = new Map();
  const byName = new Map();
  for (const c of rows) {
    push(byPhone, phoneKey(c.phone), c);
    if (c.village_id) push(byName, `${c.village_id}|${key(c.name)}`, c);
  }
  const groups = (map, reason) => [...map.values()].filter((g) => g.length > 1).map((g) => ({ reason, customers: g.map(plain) }));
  return [...groups(byPhone, 'PHONE'), ...groups(byName, 'NAME_VILLAGE')];
}

module.exports = { run, batches, undo, duplicates, MAX_ROWS };
