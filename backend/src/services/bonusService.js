// Monthly free tanks for agents: entitled = charged FILL tanks of the previous month x bonus rate.
// Fractions round up (docs/REQUIREMENTS.md B1, owner confirmed 2026-11-07).
const { Op, QueryTypes } = require('sequelize');
const { AuditLog, BonusPeriod, Customer, sequelize } = require('../models');
const { bonusEntitlement } = require('../utils/money');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');

function previousPeriod(period) {
  const [y, mo] = period.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

function nextPeriod(period) {
  const [y, mo] = period.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
}

function currentPeriod(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
}

async function chargedFillTanks(customerId, period, transaction) {
  const [row] = await sequelize.query(
    `SELECT COALESCE(SUM(si.qty_charged), 0) AS qty
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN products p ON p.id = si.product_id
      WHERE s.customer_id = :customerId AND s.status = 'COMPLETED' AND p.kind = 'FILL'
        AND s.sale_date BETWEEN :start AND LAST_DAY(:start)`,
    { replacements: { customerId, start: `${period}-01` }, type: QueryTypes.SELECT, transaction },
  );
  return Number(row.qty);
}

// The period an agent's bill on this date draws free tanks from. The month is worked out on the agent's
// first bill of that month, from last month's charged tanks, so nobody has to press a button first.
// The button (generate) is still there to work a month out again after late bills for the base month.
// create=false (the sale form preview) returns an unsaved row; null when the month was closed or has no bonus.
async function periodForSale(customer, saleDate, transaction, { create, ctx }) {
  const period = saleDate.slice(0, 7);
  const row = await BonusPeriod.findOne({
    where: { customer_id: customer.id, period },
    transaction,
    lock: create && transaction ? transaction.LOCK.UPDATE : undefined,
  });
  if (row) return row.status === 'OPEN' ? row : null;
  if (customer.bonus_bp <= 0 || period > currentPeriod()) return null;
  const base = previousPeriod(period);
  const baseQty = await chargedFillTanks(customer.id, base, transaction);
  const data = { customer_id: customer.id, period, base_qty: baseQty, bonus_bp: customer.bonus_bp, entitled_qty: bonusEntitlement(baseQty, customer.bonus_bp), used_qty: 0, status: 'OPEN' };
  if (!create) return BonusPeriod.build(data);
  const created = await BonusPeriod.create(data, { transaction });
  await audit.log(ctx, { action: 'CREATE', table: 'bonus_periods', recordId: created.id, after: { ...created.get({ plain: true }), auto: true } }, transaction);
  // Free tanks do not carry over (B1): the agent's previous month closes, as the button does for everyone
  await BonusPeriod.update({ status: 'CLOSED' }, { where: { customer_id: customer.id, period: base, status: 'OPEN' }, transaction });
  return created;
}

// Was this month's figure last typed in by hand (setManual)? Only setManual logs a note; working the month out
// again writes a newer entry without one. The row alone cannot tell: the screen sends no base tanks, so its base
// is 0, the same as a month worked out before any bill existed.
async function setByHand(rowId, transaction) {
  const last = await AuditLog.findOne({ where: { table_name: 'bonus_periods', record_id: rowId }, order: [['id', 'DESC']], transaction });
  return !!last?.after_json?.note;
}

// A bill dated in month M was added or voided after month M+1's free tanks were worked out from M:
// work M+1 out again in the same transaction (owner 2026-12-13, AUDIT_REPORT item 1).
// delta = the charged FILL tanks this bill adds (+) or takes away (-). A month set by hand (go-live opening), or
// whose base no longer matches the bills before this change (an older rule), is left as it is.
// When the agent already took more free tanks than the new entitlement, the entitlement stops at what was
// taken (tanks handed over cannot be taken back) and the caller is told, so the owner can settle it.
async function recheckNextMonth(customer, saleDate, delta, t, ctx) {
  if (!delta || customer.category !== 'AGENT') return null;
  const base = saleDate.slice(0, 7);
  const row = await BonusPeriod.findOne({ where: { customer_id: customer.id, period: nextPeriod(base) }, transaction: t, lock: t.LOCK.UPDATE });
  if (!row) return null;
  const baseQty = await chargedFillTanks(customer.id, base, t);
  if (row.base_qty !== baseQty - delta || await setByHand(row.id, t)) return null;
  const entitled = bonusEntitlement(baseQty, row.bonus_bp);
  const kept = Math.max(entitled, row.used_qty);
  const before = row.get({ plain: true });
  await row.update({ base_qty: baseQty, entitled_qty: kept }, { transaction: t });
  await audit.log(ctx, { action: 'UPDATE', table: 'bonus_periods', recordId: row.id, before, after: { ...row.get({ plain: true }), auto: 'base month changed', entitled_by_rule: entitled } }, t);
  return kept > entitled ? { period: row.period, entitled_qty: entitled, used_qty: row.used_qty } : null;
}

async function generate(body, ctx) {
  const period = v.period(body.period, 'period');
  if (period > currentPeriod()) throw AppError.badRequest('period: cannot generate a future month (the base month is not finished)');
  const base = previousPeriod(period);

  return sequelize.transaction(async (t) => {
    const agents = await Customer.findAll({
      where: { category: 'AGENT', is_active: true, bonus_bp: { [Op.gt]: 0 } },
      transaction: t,
    });
    const results = [];
    for (const agent of agents) {
      const baseQty = await chargedFillTanks(agent.id, base, t);
      const entitled = bonusEntitlement(baseQty, agent.bonus_bp);
      const existing = await BonusPeriod.findOne({ where: { customer_id: agent.id, period }, transaction: t, lock: t.LOCK.UPDATE });
      if (existing && existing.used_qty > entitled) {
        results.push({ customer_id: agent.id, name: agent.name, skipped: 'already used more than the new entitlement', used_qty: existing.used_qty, entitled_qty: entitled });
        continue;
      }
      const data = { base_qty: baseQty, bonus_bp: agent.bonus_bp, entitled_qty: entitled, status: 'OPEN' };
      const before = existing ? existing.get({ plain: true }) : null;
      const row = existing ? await existing.update(data, { transaction: t }) : await BonusPeriod.create({ customer_id: agent.id, period, ...data }, { transaction: t });
      await audit.log(ctx, { action: existing ? 'UPDATE' : 'CREATE', table: 'bonus_periods', recordId: row.id, before, after: row }, t);
      results.push({ customer_id: agent.id, name: agent.name, base_qty: baseQty, entitled_qty: entitled, used_qty: row.used_qty });
    }
    // Free tanks do not carry over: the previous month closes (B1)
    await BonusPeriod.update({ status: 'CLOSED' }, { where: { period: base, status: 'OPEN' }, transaction: t });
    return { period, base_period: base, results };
  });
}

// Opening entitlement at go-live, when last month's sales are not in the system (B8)
async function setManual(body, ctx) {
  const data = {
    customer_id: v.id(body.customer_id, 'customer_id'),
    period: v.period(body.period, 'period'),
    entitled_qty: v.int(body.entitled_qty, 'entitled_qty', { min: 0 }),
    base_qty: v.int(body.base_qty, 'base_qty', { optional: true, min: 0 }) ?? 0,
  };
  v.str(body.note, 'note');
  return sequelize.transaction(async (t) => {
    const agent = await Customer.findByPk(data.customer_id, { transaction: t });
    if (!agent || agent.category !== 'AGENT') throw AppError.badRequest('customer_id: not an agent');
    const existing = await BonusPeriod.findOne({ where: { customer_id: data.customer_id, period: data.period }, transaction: t, lock: t.LOCK.UPDATE });
    if (existing && existing.used_qty > data.entitled_qty) throw AppError.conflict(`Already used ${existing.used_qty} free tanks this month`, { code: 'BONUS_USED', qty: existing.used_qty });
    const before = existing ? existing.get({ plain: true }) : null;
    const fields = { entitled_qty: data.entitled_qty, base_qty: data.base_qty, bonus_bp: agent.bonus_bp, status: 'OPEN' };
    const row = existing ? await existing.update(fields, { transaction: t }) : await BonusPeriod.create({ customer_id: data.customer_id, period: data.period, ...fields }, { transaction: t });
    await audit.log(ctx, { action: existing ? 'UPDATE' : 'CREATE', table: 'bonus_periods', recordId: row.id, before, after: { ...row.get({ plain: true }), note: body.note } }, t);
    return row;
  });
}

async function list(query) {
  const where = {};
  if (query.period) where.period = v.period(query.period, 'period');
  if (query.customer_id) where.customer_id = v.id(query.customer_id, 'customer_id');
  return BonusPeriod.findAll({
    where,
    include: [{ model: Customer, as: 'customer', attributes: ['id', 'code', 'name'] }],
    order: [['period', 'DESC'], ['customer_id', 'ASC']],
    limit: 200,
  });
}

module.exports = { generate, setManual, list, periodForSale, recheckNextMonth, chargedFillTanks, previousPeriod, nextPeriod, currentPeriod };
