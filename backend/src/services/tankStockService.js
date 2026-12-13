// Tanks at the plant, by owner (owner, 2026-11-10).
// AGENT pool: an agent's own tanks left with us = dropped off (tank intakes) - taken out (FILL tanks on their bills).
//   Cached in customers.tanks_stored. It may go below zero when a drop-off was not recorded: shown, not refused.
// AGENT_FULL pool: of those, the ones washed and full waiting for pickup = washed (wash lines of that agent) -
//   taken out. Cached in customers.tanks_ready; not washed yet = tanks_stored - tanks_ready.
// FULL pool: the plant's own full tanks ready to go = count + plant tanks washed - loaded on runs
//   + brought back full when a run closes - water sold at the plant (delivered water comes off the truck).
//   Not cached: the sum of its rows. Until the first count the number is unknown (counted = false).
// Every change is a signed row in tank_stock_moves; voiding a document adds rows that cancel its own.
// Guards (owner, 2026-11-10: "close every point where the numbers can contradict"): once the full tanks were
// counted the first time (go-live), every save keeps full >= 0, empties at the plant >= 0 and, per agent,
// 0 <= washed-waiting <= stored. A save that would break one is refused with the numbers instead of saved.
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

// Cancels whatever a document moved (per pool and agent), e.g. when it is voided. Refused when that would leave
// the tank counts worse than before (the tanks it made were used since: void the later documents first).
// guard: false when the caller checks around more changes itself (see snapshot / notWorse).
async function reverse(t, ctx, refTable, refId, note, { guard = true } = {}) {
  const rows = await TankStockMove.findAll({ where: { ref_table: refTable, ref_id: refId }, transaction: t });
  const sums = new Map();
  for (const r of rows) {
    const key = `${r.pool}:${r.customer_id || ''}`;
    sums.set(key, { pool: r.pool, customerId: r.customer_id, qty: (sums.get(key)?.qty || 0) + r.qty });
  }
  const scope = { agentIds: [...new Set(rows.filter((r) => r.customer_id).map((r) => r.customer_id))], plant: rows.some((r) => r.pool === 'FULL') };
  const before = guard ? await snapshot(t, scope) : null;
  for (const s of sums.values()) await move(t, ctx, { ...s, type: 'VOID', qty: -s.qty, refTable, refId, note });
  if (guard) await notWorse(t, before);
}

// ---- Guards ----
// The plant's own tanks now, read inside the transaction (the TANK product row is the lock that queues tank
// saves). null until the tank product exists and the full tanks were counted once: nothing to hold to before.
async function plantNow(t) {
  await sequelize.query("SELECT id FROM products WHERE kind = 'TANK' AND track_stock = 1 AND is_active = 1 FOR UPDATE", { transaction: t });
  const { tankPool } = require('./reportService');
  const pool = await tankPool(t);
  const full = await fullStock(t);
  if (!pool || !full.counted) return null;
  return { at_plant: pool.at_plant, full: full.qty, empty: pool.at_plant - full.qty };
}
const nums = (now) => ({ at_plant: now.at_plant, full: now.full, empty: now.empty });

// Empty plant tanks about to be used up: washed full, fewer tanks owned, more left with customers
async function needEmpties(t, qty, what) {
  if (!(qty > 0)) return;
  const now = await plantNow(t);
  if (now && qty > now.empty) {
    throw AppError.conflict(`Only ${Math.max(0, now.empty)} empty plant tanks are at the plant, ${what} needs ${qty}`, { code: 'NOT_ENOUGH_EMPTIES', qty, ...nums(now) });
  }
}

// Full plant tanks about to leave: loaded on a truck, water sold at the plant
async function needFull(t, qty, what) {
  if (!(qty > 0)) return;
  const now = await plantNow(t);
  if (now && qty > now.full) {
    throw AppError.conflict(`Only ${Math.max(0, now.full)} full plant tanks are ready, ${what} needs ${qty}`, { code: 'NOT_ENOUGH_FULL', qty, ...nums(now) });
  }
}

// Tracking is on once the full tanks were counted (the go-live count): agents' rules follow the same switch
async function trackingOn(t) {
  return (await fullStock(t)).counted;
}

// An agent taking FILL tanks: only their own tanks left here, and only the washed ones
async function needAgentReady(t, customer, take) {
  if (!(take > 0) || !(await trackingOn(t))) return;
  const c = await Customer.findByPk(customer.id, { transaction: t, lock: t.LOCK.UPDATE });
  if (take > c.tanks_stored) {
    throw AppError.conflict(`${c.name} has only ${c.tanks_stored} tanks left at the plant; record the drop-off first`, { code: 'AGENT_TANKS_NOT_STORED', name: c.name, qty: take, stored: c.tanks_stored, ready: c.tanks_ready });
  }
  if (take > c.tanks_ready) {
    throw AppError.conflict(`Only ${Math.max(0, c.tanks_ready)} of ${c.name}'s tanks are recorded washed; record the wash first`, { code: 'AGENT_TANKS_NOT_WASHED', name: c.name, qty: take, stored: c.tanks_stored, ready: c.tanks_ready });
  }
}

// Agent tanks on a wash record: only ones dropped off and not washed yet
async function needAgentWaiting(t, customerId, qty) {
  if (!(qty > 0) || !(await trackingOn(t))) return;
  const c = await Customer.findByPk(customerId, { transaction: t, lock: t.LOCK.UPDATE });
  const waiting = c.tanks_stored - c.tanks_ready;
  if (qty > waiting) {
    throw AppError.conflict(`${c.name} has only ${Math.max(0, waiting)} tanks waiting to wash; record the drop-off first`, { code: 'AGENT_NOT_WAITING', name: c.name, qty, unwashed: waiting, stored: c.tanks_stored, ready: c.tanks_ready });
  }
}

// How far the counts are off now (0 = all hold). Agents are locked before the tank row, the order every save uses.
async function snapshot(t, { agentIds = [], plant = false }) {
  let bad = 0;
  for (const id of agentIds) {
    const c = await Customer.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (c) bad += Math.max(0, -c.tanks_ready) + Math.max(0, c.tanks_ready - c.tanks_stored);
  }
  if (plant) {
    const now = await plantNow(t);
    if (now) bad += Math.max(0, -now.full) + Math.max(0, -now.empty);
  }
  return { agentIds, plant, bad };
}

async function notWorse(t, before) {
  const after = await snapshot(t, before);
  if (after.bad > before.bad) {
    throw AppError.conflict('The tanks of this document were used since: void the later documents first', { code: 'TANKS_USED' });
  }
}

// A bill: agents take their own tanks out (FILL, free ones included); water sold at the plant leaves the full stock.
// Water handed over on a delivery run came off the truck, which already left the full stock when it was loaded.
async function forSale(t, ctx, { customer, lines, sale, fromTruck }) {
  const qtyOf = (kind) => lines.filter((l) => l.product.kind === kind).reduce((s, l) => s + l.qty_total, 0);
  const base = { refTable: 'sales', refId: sale.id, note: sale.sale_no, date: sale.sale_date };
  if (customer.category === 'AGENT') await needAgentReady(t, customer, qtyOf('FILL'));
  if (!fromTruck) await needFull(t, qtyOf('WATER'), 'the water sold');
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
    intake_date: v.date(b.intake_date, 'intake_date', { notFuture: true }),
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
    if (intake.status === 'VOID') throw AppError.conflict('Intake is already void', { code: 'ALREADY_VOID' });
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
    await sequelize.query("SELECT id FROM products WHERE kind = 'TANK' AND track_stock = 1 AND is_active = 1 FOR UPDATE", { transaction: t });
    await sequelize.query("SELECT id FROM tank_stock_moves WHERE pool = 'FULL' FOR UPDATE", { transaction: t });
    // Full tanks are plant tanks at the plant: never more than those (set the tank stock first)
    const pool = await require('./reportService').tankPool(t);
    if (pool && counted > pool.at_plant) {
      throw AppError.conflict(`Only ${pool.at_plant} plant tanks are at the plant`, { code: 'FULL_OVER_PLANT', qty: counted, at_plant: pool.at_plant, owned: pool.owned });
    }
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

module.exports = { move, reverse, snapshot, notWorse, plantNow, needEmpties, needFull, needAgentWaiting, needAgentReady, forSale, agentWashPending, createIntake, voidIntake, getIntake, listIntakes, fullStock, count, summary, vientianeDay };
