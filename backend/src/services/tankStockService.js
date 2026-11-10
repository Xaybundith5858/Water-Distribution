// Tanks at the plant, by owner (owner, 2026-11-10).
// AGENT pool: an agent's own tanks left with us = dropped off (tank intakes) - taken out (FILL tanks on their bills).
//   Cached in customers.tanks_stored. It may go below zero when a drop-off was not recorded: shown, not refused.
// AGENT_FULL pool: of those, the ones washed and full waiting for pickup = washed (wash lines of that agent) -
//   taken out. Cached in customers.tanks_ready; not washed yet = tanks_stored - tanks_ready.
// FULL pool: the plant's own full tanks ready to go = count + plant tanks washed - loaded on runs
//   + brought back full when a run closes - water sold at the plant (delivered water comes off the truck).
//   Not cached: the sum of its rows. Until the first count the number is unknown (counted = false).
// Every change is a signed row in tank_stock_moves; voiding a document adds rows that cancel its own.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const docNo = require('./documentNumberService');

const { sequelize, TankIntake, TankStockMove, Customer } = m;
const MAX_QTY = 100000;
const vientianeDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(d);
const n = (x) => Number(x || 0);

// One ledger row (and the agent's cache under a row lock). Zero moves are skipped, except a count.
async function move(t, ctx, { pool, customerId = null, type, qty, counted = null, refTable = null, refId = null, note = null, date = null }) {
  if (!Number.isSafeInteger(qty)) throw new Error('tank move needs an integer qty');
  if (!qty && type !== 'COUNT') return;
  if (pool === 'AGENT' || pool === 'AGENT_FULL') {
    const customer = await Customer.findByPk(customerId, { transaction: t, lock: t.LOCK.UPDATE });
    const col = pool === 'AGENT' ? 'tanks_stored' : 'tanks_ready';
    await customer.update({ [col]: customer[col] + qty }, { transaction: t });
  }
  await TankStockMove.create({
    moved_at: new Date(), move_date: date || vientianeDay(), pool, customer_id: customerId, type, qty, counted,
    ref_table: refTable, ref_id: refId, note, created_by: ctx.user.id,
  }, { transaction: t });
}

// Cancels whatever a document moved (per pool and agent), e.g. when it is voided
async function reverse(t, ctx, refTable, refId, note) {
  const rows = await TankStockMove.findAll({ where: { ref_table: refTable, ref_id: refId }, transaction: t });
  const sums = new Map();
  for (const r of rows) {
    const key = `${r.pool}:${r.customer_id || ''}`;
    sums.set(key, { pool: r.pool, customerId: r.customer_id, qty: (sums.get(key)?.qty || 0) + r.qty });
  }
  for (const s of sums.values()) await move(t, ctx, { ...s, type: 'VOID', qty: -s.qty, refTable, refId, note });
}

// A bill: agents take their own tanks out (FILL, free ones included); water sold at the plant leaves the full stock.
// Water handed over on a delivery run came off the truck, which already left the full stock when it was loaded.
async function forSale(t, ctx, { customer, lines, sale, fromTruck }) {
  const qtyOf = (kind) => lines.filter((l) => l.product.kind === kind).reduce((s, l) => s + l.qty_total, 0);
  const base = { refTable: 'sales', refId: sale.id, note: sale.sale_no, date: sale.sale_date };
  if (customer.category === 'AGENT') {
    await move(t, ctx, { ...base, pool: 'AGENT', customerId: customer.id, type: 'TAKE', qty: -qtyOf('FILL') });
    await move(t, ctx, { ...base, pool: 'AGENT_FULL', customerId: customer.id, type: 'TAKE', qty: -qtyOf('FILL') });
  }
  if (!fromTruck) await move(t, ctx, { ...base, pool: 'FULL', type: 'SALE', qty: -qtyOf('WATER') });
}

// Agent tanks dropped off on that day and not yet put through a wash record: the rest of a wash is plant tanks
async function agentWashPending(date, t) {
  const [[r]] = await sequelize.query(`
    SELECT (SELECT COALESCE(SUM(qty), 0) FROM tank_intakes WHERE intake_date = :date AND status = 'ACTIVE') AS brought,
           (SELECT COALESCE(SUM(qty_washed - plant_qty), 0) FROM production_batches WHERE batch_date = :date AND status = 'ACTIVE' AND plant_qty IS NOT NULL) AS washed`,
  { replacements: { date }, transaction: t });
  return { brought: n(r.brought), washed: n(r.washed), pending: Math.max(0, n(r.brought) - n(r.washed)) };
}

// ---- Intakes ----
async function createIntake(body, ctx) {
  const b = body || {};
  const input = {
    intake_date: v.date(b.intake_date, 'intake_date'),
    customer_id: v.id(b.customer_id, 'customer_id'),
    qty: v.int(b.qty, 'qty', { min: 1, max: MAX_QTY }),
    note: v.str(b.note, 'note', { optional: true }),
  };
  const id = await sequelize.transaction(async (t) => {
    const customer = await Customer.findByPk(input.customer_id, { transaction: t });
    if (!customer || !customer.is_active) throw AppError.badRequest('customer_id: not found or inactive');
    if (customer.category !== 'AGENT') throw AppError.badRequest('customer_id: only agents leave their own tanks at the plant', { field: 'customer_id' });
    const no = await docNo.next('TI', t, new Date(`${input.intake_date}T12:00:00+07:00`));
    const intake = await TankIntake.create({ ...input, intake_no: no, status: 'ACTIVE', created_by: ctx.user.id }, { transaction: t });
    await move(t, ctx, { pool: 'AGENT', customerId: customer.id, type: 'INTAKE', qty: input.qty, refTable: 'tank_intakes', refId: intake.id, note: no, date: input.intake_date });
    await audit.log(ctx, { action: 'CREATE', table: 'tank_intakes', recordId: intake.id, after: intake }, t);
    return intake.id;
  });
  return getIntake(id);
}

async function voidIntake(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const intake = await TankIntake.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!intake) throw AppError.notFound();
    if (intake.status === 'VOID') throw AppError.conflict('Intake is already void');
    const before = intake.get({ plain: true });
    await reverse(t, ctx, 'tank_intakes', intake.id, `void ${intake.intake_no}`);
    await intake.update({ status: 'VOID', void_reason: reason, voided_at: new Date(), voided_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'tank_intakes', recordId: intake.id, before, after: intake }, t);
  });
  return getIntake(id);
}

const intakeInclude = [{ model: Customer, as: 'customer', attributes: ['id', 'code', 'name', 'tanks_stored', 'tanks_ready'] }, { model: m.User, as: 'creator', attributes: ['id', 'username'] }];

async function getIntake(id) {
  const intake = await TankIntake.findByPk(v.id(id, 'id'), { include: intakeInclude });
  if (!intake) throw AppError.notFound();
  return intake;
}

async function listIntakes(query, { limit, offset }) {
  const where = {};
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.intake_date = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  if (query.customer_id) where.customer_id = v.id(query.customer_id, 'customer_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  return TankIntake.findAndCountAll({ where, include: intakeInclude, order: [['intake_date', 'DESC'], ['id', 'DESC']], limit, offset });
}

// ---- Full tanks ----
async function fullStock(t) {
  const [[r]] = await sequelize.query(`
    SELECT COALESCE(SUM(qty), 0) AS qty, COUNT(CASE WHEN type = 'COUNT' THEN 1 END) AS counts,
           MAX(CASE WHEN type = 'COUNT' THEN moved_at END) AS last_count
      FROM tank_stock_moves WHERE pool = 'FULL'`, { transaction: t });
  return { counted: n(r.counts) > 0, qty: n(r.qty), last_count: r.last_count };
}

// Set the full tanks ready to what was counted (the first count is the opening figure)
async function count(body, ctx) {
  const b = body || {};
  const counted = v.int(b.counted, 'counted', { min: 0, max: MAX_QTY });
  const note = v.str(b.note, 'note', { optional: true });
  await sequelize.transaction(async (t) => {
    await sequelize.query("SELECT id FROM tank_stock_moves WHERE pool = 'FULL' FOR UPDATE", { transaction: t });
    const now = await fullStock(t);
    await move(t, ctx, { pool: 'FULL', type: 'COUNT', qty: counted - now.qty, counted, note });
    await audit.log(ctx, { action: 'COUNT', table: 'tank_stock_moves', recordId: null, before: { full: now.qty }, after: { full: counted, note } }, t);
  });
  return summary({});
}

// What the plant holds today: full tanks ready, empties, each agent's stored tanks and today's drop-offs/pickups
async function summary(query) {
  const date = query.date ? v.date(query.date, 'date') : vientianeDay();
  const full = await fullStock();
  const { tankPool } = require('./reportService');
  const pool = await tankPool();
  const [agents] = await sequelize.query(`
    SELECT c.id, c.code, c.name, c.tanks_stored AS stored_qty, c.tanks_ready AS ready_qty,
           (SELECT COALESCE(SUM(l.qty), 0) FROM production_lines l JOIN production_batches b ON b.id = l.batch_id
             WHERE l.customer_id = c.id AND b.batch_date = :date AND b.status = 'ACTIVE') AS washed,
           (SELECT COALESCE(SUM(i.qty), 0) FROM tank_intakes i WHERE i.customer_id = c.id AND i.intake_date = :date AND i.status = 'ACTIVE') AS brought,
           (SELECT COALESCE(SUM(si.qty_total), 0) FROM sales s JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id AND p.kind = 'FILL'
             WHERE s.customer_id = c.id AND s.sale_date = :date AND s.status = 'COMPLETED') AS taken
      FROM customers c
     WHERE c.category = 'AGENT' AND (c.is_active = 1 OR c.tanks_stored <> 0 OR c.tanks_ready <> 0)
     ORDER BY c.name`, { replacements: { date } });
  return {
    date,
    full,
    // Plant tanks at the plant that are not full; null until both the tanks and the full ones are counted
    empty_at_plant: pool && full.counted ? pool.at_plant - full.qty : null,
    at_plant: pool ? pool.at_plant : null,
    // stored = at the plant in all; ready = washed and full of those; unwashed = the rest (washed/brought/taken: that day)
    agents: agents.map((a) => ({
      id: a.id, code: a.code, name: a.name, stored: n(a.stored_qty), ready: n(a.ready_qty), unwashed: n(a.stored_qty) - n(a.ready_qty),
      brought: n(a.brought), washed: n(a.washed), taken: n(a.taken),
    })),
    wash: await agentWashPending(date),
  };
}

module.exports = { move, reverse, forSale, agentWashPending, createIntake, voidIntake, getIntake, listIntakes, fullStock, count, summary, vientianeDay };
