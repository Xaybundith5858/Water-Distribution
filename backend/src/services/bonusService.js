// Monthly free tanks for agents: entitled = charged FILL tanks of the previous month x bonus rate.
// Rounding and carry-over follow docs/REQUIREMENTS.md B1 (pending owner confirmation).
const { Op, QueryTypes } = require('sequelize');
const { BonusPeriod, Customer, sequelize } = require('../models');
const { bonusEntitlement } = require('../utils/money');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');

function previousPeriod(period) {
  const [y, mo] = period.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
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

// The open period a sale on this date may draw free tanks from (locked for the caller's transaction)
async function openPeriodFor(customerId, saleDate, transaction, lock = true) {
  return BonusPeriod.findOne({
    where: { customer_id: customerId, period: saleDate.slice(0, 7), status: 'OPEN' },
    transaction,
    lock: lock && transaction ? transaction.LOCK.UPDATE : undefined,
  });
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
    if (existing && existing.used_qty > data.entitled_qty) throw AppError.conflict(`Already used ${existing.used_qty} free tanks this month`);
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

module.exports = { generate, setManual, list, openPeriodFor, chargedFillTanks, previousPeriod, currentPeriod };
