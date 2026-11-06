// Shop details for slips and statements, and the plant-wide numbers that are owner settings (settings.manage).
// wash_rate is copied onto each washing batch when recorded, so a new rate only affects batches recorded after it.
const { sequelize, CompanySetting } = require('../models');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const audit = require('./auditService');

const FIELDS = ['name', 'phone', 'address', 'receipt_footer', 'wash_rate', 'tank_deposit_amount', 'debt_alert_days'];
const pick = (row) => Object.fromEntries(FIELDS.map((f) => [f, row[f] ?? null]));

async function get() {
  const row = await CompanySetting.findOne({ order: [['id', 'ASC']] });
  if (!row) throw AppError.notFound('Company settings missing; run npm run db:seed');
  return pick(row);
}

function clean(b) {
  const out = {};
  if (b.name !== undefined) out.name = v.str(b.name, 'name', { max: 160 });
  if (b.phone !== undefined) out.phone = v.str(b.phone, 'phone', { optional: true, max: 40 });
  if (b.address !== undefined) out.address = v.str(b.address, 'address', { optional: true, max: 255 });
  if (b.receipt_footer !== undefined) out.receipt_footer = v.str(b.receipt_footer, 'receipt_footer', { optional: true, max: 255 });
  if (b.wash_rate !== undefined) out.wash_rate = v.lak(b.wash_rate, 'wash_rate', { max: 1000000 });
  // A new deposit applies to tanks handed out from now on; deposits already held keep their amount
  if (b.tank_deposit_amount !== undefined) out.tank_deposit_amount = v.lak(b.tank_deposit_amount, 'tank_deposit_amount', { max: 10000000 });
  if (b.debt_alert_days !== undefined) out.debt_alert_days = v.int(b.debt_alert_days, 'debt_alert_days', { min: 1, max: 3650 });
  if (!Object.keys(out).length) throw AppError.badRequest('Nothing to update');
  return out;
}

async function update(body, ctx) {
  const data = clean(body || {});
  return sequelize.transaction(async (t) => {
    const row = await CompanySetting.findOne({ order: [['id', 'ASC']], transaction: t, lock: t.LOCK.UPDATE });
    if (!row) throw AppError.notFound('Company settings missing; run npm run db:seed');
    const before = pick(row);
    await row.update(data, { transaction: t });
    await audit.log(ctx, { action: 'UPDATE', table: 'company_settings', recordId: row.id, before, after: pick(row) }, t);
    return pick(row);
  });
}

module.exports = { get, update };
