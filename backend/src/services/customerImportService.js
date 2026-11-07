// Customers from a spreadsheet. The screen reads the file and sends plain rows; every row is checked
// here first. dry_run returns the check only. A real import saves all rows in one transaction, or none
// when any row has an error, so a file is never half imported.
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const masterService = require('./masterService');
const tankService = require('./tankService');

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

async function check(rows) {
  const villages = await villageIndex();
  const existing = await m.Customer.findAll({ attributes: ['name', 'phone'] });
  const names = new Set(existing.map((c) => key(c.name)));
  const phones = new Set(existing.filter((c) => c.phone).map((c) => key(c.phone)));
  const seenNames = new Set();
  const seenPhones = new Set();
  return rows.map((raw, i) => {
    const row = raw && typeof raw === 'object' ? raw : {};
    const errors = [];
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
    const n = key(row.name);
    if (n && names.has(n)) errors.push({ code: 'NAME_EXISTS' });
    else if (n && seenNames.has(n)) errors.push({ code: 'NAME_TWICE' });
    const p = key(row.phone);
    if (p && phones.has(p)) errors.push({ code: 'PHONE_EXISTS' });
    else if (p && seenPhones.has(p)) errors.push({ code: 'PHONE_TWICE' });
    if (n) seenNames.add(n);
    if (p) seenPhones.add(p);
    return { line: Number.isInteger(row.line) ? row.line : i + 2, name: row.name ?? null, errors, body };
  });
}

async function run(input, ctx) {
  input = input || {};
  const rows = v.arr(input.rows, 'rows', { min: 1, max: MAX_ROWS });
  const dryRun = input.dry_run === true;
  const checked = await check(rows);
  const bad = checked.filter((r) => r.errors.length).length;
  const report = checked.map(({ line, name, errors }) => ({ line, name, errors }));
  if (dryRun) return { dry_run: true, total: checked.length, valid: checked.length - bad, invalid: bad, rows: report };
  if (bad) throw AppError.badRequest(`${bad} row(s) have errors`, { rows: report.filter((r) => r.errors.length) });
  const codes = await m.sequelize.transaction(async (t) => {
    const out = [];
    for (const r of checked) out.push((await masterService.createIn(t, 'customers', r.body, ctx)).code);
    return out;
  });
  return { dry_run: false, total: codes.length, valid: codes.length, invalid: 0, codes, rows: report };
}

module.exports = { run, MAX_ROWS };
