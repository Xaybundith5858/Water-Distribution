// Washing/filling batches. Wage = tanks x wash rate. Two ways to record (owner, 2026-11-06):
// - per person: workers [{ employee_id, qty }], each paid for their own count
// - counted together: worker_ids + qty_washed, the total split equally among them
// Whose tanks (owner, 2026-11-10): lines [{ employee_id?, customer_id (agent) | null (plant), qty }] say how many of
// each owner's tanks were washed (and by whom, when every line has employee_id = counted per person). With lines,
// qty_washed / plant_qty / the per-person counts come from them; agents' washed tanks become full, waiting for pickup.
// Caps used come out of CAP stock. The daily reconcile compares tanks washed with tanks sold.
const { Op, QueryTypes } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');
const { splitEvenly } = require('../utils/money');
const tankStock = require('./tankStockService');

const { sequelize, ProductionBatch, ProductionWorker, ProductionLine, Employee, Product, CompanySetting, Customer } = m;

// Tanks in one wash record (and caps used): a typing slip guard, far above a real day
const MAX_WASHED = 100000;

// Lines (whose tanks, by whom): turned into the old inputs so the rest of the record is worked out the same way
function parseLines(body) {
  const lines = v.arr(body.lines, 'lines', { max: 200 }).map((l, i) => ({
    employee_id: l && l.employee_id != null ? v.id(l.employee_id, `lines[${i}].employee_id`) : null,
    customer_id: l && l.customer_id != null ? v.id(l.customer_id, `lines[${i}].customer_id`) : null,
    qty: v.int(l && l.qty, `lines[${i}].qty`, { min: 1, max: MAX_WASHED }),
  }));
  if (!lines.length) throw AppError.badRequest('lines: at least one line', { field: 'lines' });
  if (body.plant_qty != null || body.workers != null || body.qty_washed != null) throw AppError.badRequest('lines: send lines alone, without plant_qty, workers or qty_washed');
  const perPerson = lines.every((l) => l.employee_id);
  if (!perPerson && lines.some((l) => l.employee_id)) throw AppError.badRequest('lines: give every line a worker (counted per person) or none (counted together)', { field: 'lines' });
  const keys = lines.map((l) => `${l.employee_id}:${l.customer_id}`);
  if (new Set(keys).size !== keys.length) throw AppError.badRequest('lines: the same worker and owner twice', { field: 'lines' });
  const total = lines.reduce((s, l) => s + l.qty, 0);
  if (total > MAX_WASHED) throw AppError.badRequest(`lines: total must be at most ${MAX_WASHED}`, { field: 'lines' });
  const out = { ...body, plant_qty: lines.filter((l) => !l.customer_id).reduce((s, l) => s + l.qty, 0) };
  delete out.lines;
  if (perPerson) {
    const byEmp = new Map();
    for (const l of lines) byEmp.set(l.employee_id, (byEmp.get(l.employee_id) || 0) + l.qty);
    out.workers = [...byEmp].map(([employee_id, qty]) => ({ employee_id, qty }));
  } else {
    out.qty_washed = total;
  }
  return { body: out, lines };
}

function parseInput(raw) {
  const parsed = raw.lines != null ? parseLines(raw) : { body: raw, lines: null };
  const body = parsed.body;
  const perPerson = body.workers != null;
  const counts = perPerson
    ? v.arr(body.workers, 'workers', { max: 30 }).map((w, i) => ({
      employee_id: v.id(w && w.employee_id, `workers[${i}].employee_id`),
      qty: v.int(w && w.qty, `workers[${i}].qty`, { min: 1, max: MAX_WASHED }),
    }))
    : null;
  const workers = perPerson ? counts.map((c) => c.employee_id) : v.arr(body.worker_ids, 'worker_ids', { max: 30 }).map((w, i) => v.id(w, `worker_ids[${i}]`));
  if (new Set(workers).size !== workers.length) throw AppError.badRequest('worker_ids: each worker may appear only once');
  // Counted per person: the batch total has the same ceiling as a batch counted together
  if (perPerson && counts.reduce((sum, c) => sum + c.qty, 0) > MAX_WASHED) throw AppError.badRequest(`workers: total must be at most ${MAX_WASHED}`, { field: 'workers' });
  return {
    counts,
    batch_date: v.date(body.batch_date, 'batch_date', { notFuture: true }),
    shift: v.oneOf(body.shift, 'shift', ['MORNING', 'EVENING', 'EXTRA'], { optional: true }),
    team_name: v.str(body.team_name, 'team_name', { optional: true, max: 60 }),
    qty_washed: perPerson ? counts.reduce((sum, c) => sum + c.qty, 0) : v.int(body.qty_washed, 'qty_washed', { min: 1, max: MAX_WASHED }),
    caps_used: v.int(body.caps_used, 'caps_used', { optional: true, min: 0, max: MAX_WASHED }) ?? 0,
    plant_qty: v.int(body.plant_qty, 'plant_qty', { optional: true, min: 0, max: MAX_WASHED }),
    note: v.str(body.note, 'note', { optional: true }),
    workers,
    lines: parsed.lines,
  };
}

async function capProduct(t) {
  return Product.findOne({ where: { kind: 'CAP', track_stock: true, is_active: true }, order: [['id', 'ASC']], transaction: t });
}

async function create(body, ctx) {
  const input = parseInput(body || {});
  const id = await sequelize.transaction(async (t) => {
    const employees = await Employee.findAll({ where: { id: input.workers }, transaction: t });
    // A month already paid out cannot get more wash wages for that person (they would never be paid)
    const paidAlready = await m.Payroll.count({ where: { period: input.batch_date.slice(0, 7), status: 'PAID', employee_id: input.workers }, transaction: t });
    if (paidAlready) throw AppError.conflict('Wages for this month are already paid', { code: 'PAYROLL_PAID' });
    if (employees.length !== input.workers.length) throw AppError.badRequest('worker_ids: unknown employee');
    const inactive = employees.find((e) => !e.is_active);
    if (inactive) throw AppError.badRequest(`worker_ids: ${inactive.nickname} is inactive`);
    // Keep the request's worker order, so the leftover kip goes to the first workers listed
    const ordered = input.workers.map((wid) => employees.find((e) => e.id === wid));

    const settings = await CompanySetting.findOne({ order: [['id', 'ASC']], transaction: t });
    const rate = settings ? settings.wash_rate : 0;
    const wageTotal = input.qty_washed * rate;
    const wages = input.counts ? input.counts.map((c) => c.qty * rate) : splitEvenly(wageTotal, ordered.length);
    const shares = input.counts ? input.counts.map((c) => c.qty * 100) : splitEvenly(input.qty_washed * 100, ordered.length);

    // Of the tanks washed, how many are the plant's own (they become full tanks ready to go). Not sent: the
    // agents' tanks dropped off that day and not yet washed come first, the rest are plant tanks.
    if (input.plant_qty != null && input.plant_qty > input.qty_washed) throw AppError.badRequest(`plant_qty: at most the ${input.qty_washed} tanks washed`, { field: 'plant_qty' });
    // Agents named on the lines must be agents
    const agentIds = [...new Set((input.lines || []).filter((l) => l.customer_id).map((l) => l.customer_id))];
    if (agentIds.length) {
      const agents = await Customer.findAll({ where: { id: agentIds }, transaction: t });
      const bad = agentIds.find((cid) => !agents.find((a) => a.id === cid && a.category === 'AGENT'));
      if (bad) throw AppError.badRequest('lines: customer_id must be an agent', { field: 'lines' });
    }
    const plantQty = input.plant_qty ?? Math.max(0, input.qty_washed - (await tankStock.agentWashPending(input.batch_date, t)).pending);
    // Only tanks that are here and empty can be washed: each agent's waiting ones, the plant's empties
    for (const cid of agentIds) {
      await tankStock.needAgentWaiting(t, cid, input.lines.filter((l) => l.customer_id === cid).reduce((s, l) => s + l.qty, 0));
    }
    await tankStock.needEmpties(t, plantQty, 'the plant tanks washed');
    const batchNo = await docNo.next('PD', t, new Date(`${input.batch_date}T12:00:00+07:00`));
    const batch = await ProductionBatch.create({
      batch_no: batchNo, batch_date: input.batch_date, shift: input.shift,
      team_name: input.team_name || ordered.map((e) => e.nickname).join(', ').slice(0, 60),
      qty_washed: input.qty_washed, plant_qty: plantQty, caps_used: input.caps_used, rate, wage_total: wageTotal,
      status: 'ACTIVE', note: input.note, created_by: ctx.user.id,
    }, { transaction: t });

    for (const [i, emp] of ordered.entries()) {
      await ProductionWorker.create({ batch_id: batch.id, employee_id: emp.id, share_qty_x100: shares[i], wage_amount: wages[i] }, { transaction: t });
    }
    for (const l of input.lines || []) {
      await ProductionLine.create({ batch_id: batch.id, employee_id: l.employee_id, customer_id: l.customer_id, qty: l.qty }, { transaction: t });
    }
    await tankStock.move(t, ctx, { pool: 'FULL', type: 'WASH', qty: plantQty, refTable: 'production_batches', refId: batch.id, note: batchNo, date: input.batch_date });
    for (const cid of agentIds) {
      const qty = input.lines.filter((l) => l.customer_id === cid).reduce((s, l) => s + l.qty, 0);
      await tankStock.move(t, ctx, { pool: 'AGENT_FULL', customerId: cid, type: 'WASH', qty, refTable: 'production_batches', refId: batch.id, note: batchNo, date: input.batch_date });
    }
    if (input.caps_used > 0) {
      const cap = await capProduct(t);
      if (!cap) throw AppError.conflict('No tracked CAP product to take caps from', { code: 'SETUP_MISSING' });
      await ledger.moveStock(t, ctx, { productId: cap.id, qty: -input.caps_used, type: 'PRODUCE_USE', refTable: 'production_batches', refId: batch.id, note: batchNo });
    }
    await audit.log(ctx, { action: 'CREATE', table: 'production_batches', recordId: batch.id, after: { ...batch.get({ plain: true }), lines: input.lines, workers: ordered.map((e, i) => ({ employee_id: e.id, share_qty_x100: shares[i], wage_amount: wages[i] })) } }, t);
    return batch.id;
  });
  return get(id);
}

async function voidBatch(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const batch = await ProductionBatch.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!batch) throw AppError.notFound();
    if (batch.status === 'VOID') throw AppError.conflict('Batch is already void', { code: 'ALREADY_VOID' });
    // Wages already paid out through a payroll cannot be pulled back by voiding the batch
    const workers = await ProductionWorker.findAll({ where: { batch_id: batch.id }, transaction: t });
    if (workers.some((w) => w.wash_payment_id)) throw AppError.conflict('Wash wages of this record are already paid: void the wash payment first', { code: 'WASH_PAID' });
    const paid = await m.Payroll.count({
      where: { period: batch.batch_date.slice(0, 7), status: 'PAID', employee_id: workers.map((w) => w.employee_id) },
      transaction: t,
    });
    if (paid) throw AppError.conflict('Wages for this month are already paid', { code: 'PAYROLL_PAID' });
    const before = batch.get({ plain: true });
    if (batch.caps_used > 0) {
      const cap = await capProduct(t);
      if (cap) await ledger.moveStock(t, ctx, { productId: cap.id, qty: batch.caps_used, type: 'VOID', refTable: 'production_batches', refId: batch.id, note: `void ${batch.batch_no}` });
    }
    await tankStock.reverse(t, ctx, 'production_batches', batch.id, `void ${batch.batch_no}`);
    await batch.update({ status: 'VOID', void_reason: reason }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'production_batches', recordId: batch.id, before, after: batch }, t);
  });
  return get(id);
}

async function get(id) {
  const batch = await ProductionBatch.findByPk(v.id(id, 'id'), {
    include: [
      { model: ProductionWorker, as: 'workers', include: [{ model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname'] }] },
      { model: ProductionLine, as: 'lines', include: [{ model: Employee, as: 'employee', attributes: ['id', 'nickname'] }, { model: Customer, as: 'customer', attributes: ['id', 'code', 'name'] }] },
    ],
    order: [[{ model: ProductionWorker, as: 'workers' }, 'id', 'ASC'], [{ model: ProductionLine, as: 'lines' }, 'id', 'ASC']],
  });
  if (!batch) throw AppError.notFound();
  return batch;
}

async function list(query, { limit, offset }) {
  const where = {};
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.batch_date = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  return ProductionBatch.findAndCountAll({
    where,
    include: [{ model: ProductionWorker, as: 'workers', include: [{ model: Employee, as: 'employee', attributes: ['id', 'nickname'] }] }],
    distinct: true,
    order: [['batch_date', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
}

// Per day: tanks washed vs FILL tanks that left (sold, bonus and gifts). A gap is what the owner chases.
async function reconcile(query) {
  const from = v.date(query.date_from, 'date_from');
  const to = v.date(query.date_to, 'date_to');
  if (to < from) throw AppError.badRequest('date_to: must not be before date_from', { code: 'DATE_ORDER', field: 'date_to' });
  const rows = await sequelize.query(
    `SELECT d.day,
            COALESCE(w.washed, 0) AS washed,
            COALESCE(s.out_total, 0) AS tanks_out,
            COALESCE(s.out_charged, 0) AS tanks_charged,
            COALESCE(s.out_free, 0) AS tanks_free,
            COALESCE(s.out_water, 0) AS tanks_water
       FROM (SELECT batch_date AS day FROM production_batches WHERE status = 'ACTIVE' AND batch_date BETWEEN :from AND :to
             UNION
             SELECT sale_date FROM sales WHERE status = 'COMPLETED' AND sale_date BETWEEN :from AND :to) d
       LEFT JOIN (SELECT batch_date, SUM(qty_washed) AS washed FROM production_batches
                   WHERE status = 'ACTIVE' AND batch_date BETWEEN :from AND :to GROUP BY batch_date) w ON w.batch_date = d.day
       LEFT JOIN (SELECT s.sale_date, SUM(si.qty_total) AS out_total, SUM(si.qty_charged) AS out_charged, SUM(si.qty_free) AS out_free,
                         SUM(CASE WHEN p.kind = 'WATER' THEN si.qty_total ELSE 0 END) AS out_water
                    FROM sales s JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id
                   WHERE s.status = 'COMPLETED' AND p.kind IN ('FILL', 'WATER') AND s.sale_date BETWEEN :from AND :to
                   GROUP BY s.sale_date) s ON s.sale_date = d.day
      ORDER BY d.day`,
    { replacements: { from, to }, type: QueryTypes.SELECT },
  );
  const days = rows.map((r) => {
    const washed = Number(r.washed);
    const out = Number(r.tanks_out);
    // tanks_out = agents' tanks filled (FILL) + water sold in plant tanks (WATER); all of them were washed
    return { date: r.day, washed, tanks_out: out, tanks_water: Number(r.tanks_water), tanks_charged: Number(r.tanks_charged), tanks_free: Number(r.tanks_free), diff: washed - out };
  });
  const sum = (k) => days.reduce((s, d) => s + d[k], 0);
  return { date_from: from, date_to: to, days, totals: { washed: sum('washed'), tanks_out: sum('tanks_out'), tanks_water: sum('tanks_water'), diff: sum('diff') } };
}

// Wage per worker for a month, from ACTIVE batches (feeds payroll)
async function wagesForPeriod(query) {
  const period = v.period(query.period, 'period');
  const rows = await sequelize.query(
    `SELECT e.id AS employee_id, e.code, e.nickname,
            COUNT(*) AS days, SUM(w.share_qty_x100) AS share_qty_x100, SUM(w.wage_amount) AS wage_amount
       FROM production_workers w
       JOIN production_batches b ON b.id = w.batch_id
       JOIN employees e ON e.id = w.employee_id
      WHERE b.status = 'ACTIVE' AND b.batch_date BETWEEN :start AND LAST_DAY(:start)
      GROUP BY e.id, e.code, e.nickname
      ORDER BY e.code`,
    { replacements: { start: `${period}-01` }, type: QueryTypes.SELECT },
  );
  return {
    period,
    workers: rows.map((r) => ({ employee_id: r.employee_id, code: r.code, nickname: r.nickname, batches: Number(r.days), share_qty_x100: Number(r.share_qty_x100), wage_amount: Number(r.wage_amount) })),
  };
}

module.exports = { create, voidBatch, get, list, reconcile, wagesForPeriod };
