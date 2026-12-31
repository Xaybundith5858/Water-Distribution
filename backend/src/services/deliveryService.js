// Delivery queue. A run is one trip (date, shift, vehicle, driver, tanks loaded) with its stops in
// queue order: picked by district and village, plus stops carried over from earlier runs and on-call
// orders added on the way. Delivering a stop creates a normal sale (channel WEEKEND) linked to the run,
// with an optional pay-now payment; skipping needs a reason. Closing a run carries what is left.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const docNo = require('./documentNumberService');
const saleService = require('./saleService');
const tankStock = require('./tankStockService');
const { placeInclude, flattenPlace } = require('../utils/place');

const { sequelize, DeliveryRun, DeliveryStop, Customer, Sale, SaleItem, Product } = m;
const SHIFTS = ['MORNING', 'EVENING', 'EXTRA'];
const CUSTOMER_FIELDS = ['id', 'code', 'name', 'phone', 'address', 'village_id', 'lat', 'lng', 'note', 'balance_due', 'delivery_seq', 'tanks_held', 'deposit_required', 'deposit_balance'];
// A customer with its place chain (village > district > province)
const customerInclude = (as = 'customer') => ({ model: Customer, as, attributes: CUSTOMER_FIELDS, include: [placeInclude(m)] });

// Districts with their villages and how many active retail customers live in each (for the route picker).
// Customers without a village are grouped under district_id null / village_id null.
async function routeOptions() {
  const [rows] = await sequelize.query(`
    SELECT d.id AS district_id, d.name AS district, p.name AS province, v.id AS village_id, v.name AS village, COUNT(c.id) AS customers
      FROM customers c
      LEFT JOIN areas v ON v.id = c.village_id
      LEFT JOIN areas d ON d.id = v.parent_id
      LEFT JOIN areas p ON p.id = d.parent_id
     WHERE c.category = 'RETAIL' AND c.is_active = 1
     GROUP BY d.id, d.name, p.name, v.id, v.name
     ORDER BY d.id IS NULL, p.name, d.name, v.name`);
  const districts = new Map();
  for (const r of rows) {
    const key = r.district_id || 0;
    if (!districts.has(key)) districts.set(key, { district_id: r.district_id, district: r.district, province: r.province, customers: 0, villages: [] });
    const d = districts.get(key);
    d.customers += Number(r.customers);
    d.villages.push({ village_id: r.village_id, village: r.village, customers: Number(r.customers) });
  }
  // For the run form: trucks and drivers still on an open run, and the plant's tanks (null when not counted)
  const busy = await DeliveryRun.findAll({ where: { status: 'OPEN' }, attributes: ['run_no', 'vehicle_id', 'driver_id'], raw: true });
  const { tankPool } = require('./reportService');
  return { data: [...districts.values()], busy, tank_pool: await tankPool(), full: await tankStock.fullStock() };
}

// Customers of the chosen villages in queue order: village name, delivery_seq (unset last), name.
// village_ids may hold 'none' for customers without a village.
async function routeCustomers(query) {
  const ids = [].concat(query.village_ids ?? []).map(String).filter(Boolean);
  if (!ids.length) return { data: [] };
  const named = ids.filter((x) => x !== 'none').map((x, i) => v.id(x, `village_ids[${i}]`));
  const or = [];
  if (named.length) or.push({ village_id: { [Op.in]: named } });
  if (named.length !== ids.length) or.push({ village_id: null });
  const rows = await Customer.findAll({
    attributes: CUSTOMER_FIELDS,
    where: { category: 'RETAIL', is_active: true, [Op.or]: or },
    include: [placeInclude(m)],
    order: [
      [sequelize.literal('`villageArea`.`name` IS NULL'), 'ASC'], [{ model: m.Area, as: 'villageArea' }, 'name', 'ASC'],
      [sequelize.literal('`Customer`.`delivery_seq` IS NULL'), 'ASC'], ['delivery_seq', 'ASC'], ['name', 'ASC'],
    ],
  });
  const waiting = await waitingRuns(rows.map((r) => r.id));
  const date = query.date ? v.date(query.date, 'date') : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());
  const got = await receivedOn(rows.map((r) => r.id), date);
  const last = await lastWaterQty(rows.map((r) => r.id), date);
  return {
    data: rows.map((r) => ({
      ...flattenPlace(r.get({ plain: true })),
      on_run: waiting.get(r.id)?.run_no ?? null,
      received_on_date: got.get(r.id) ?? null,
      last_qty: last.get(r.id) ?? null,
    })),
  };
}

// Water tanks on each customer's latest bill before that day (bills not voided, any channel, free ones included).
// Read only: the run form adds them up to suggest how many tanks to load.
async function lastWaterQty(customerIds, date) {
  if (!customerIds.length) return new Map();
  const [rows] = await sequelize.query(`
    SELECT customer_id, qty FROM (
      SELECT s.customer_id, SUM(CASE WHEN p.kind IN ('FILL', 'WATER') THEN si.qty_total ELSE 0 END) AS qty,
             ROW_NUMBER() OVER (PARTITION BY s.customer_id ORDER BY s.sale_date DESC, s.id DESC) AS rn
        FROM sales s
        JOIN sale_items si ON si.sale_id = s.id
        JOIN products p ON p.id = si.product_id
       WHERE s.customer_id IN (:ids) AND s.sale_date < :date AND s.status <> 'VOID'
       GROUP BY s.id, s.customer_id, s.sale_date
      HAVING qty > 0
    ) x WHERE rn = 1`, { replacements: { ids: customerIds, date } });
  return new Map(rows.map((r) => [r.customer_id, Number(r.qty)]));
}

// Water each customer already got on that day (bills not voided, any channel): { bills, qty } where qty is the
// water tanks handed over, free ones included. Only a hint for the run form: a second order the same day is allowed.
async function receivedOn(customerIds, date) {
  if (!customerIds.length) return new Map();
  const [rows] = await sequelize.query(`
    SELECT s.customer_id, COUNT(DISTINCT s.id) AS bills, COALESCE(SUM(CASE WHEN p.kind IN ('FILL', 'WATER') THEN si.qty_total ELSE 0 END), 0) AS qty
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      JOIN products p ON p.id = si.product_id
     WHERE s.customer_id IN (:ids) AND s.sale_date = :date AND s.status <> 'VOID'
     GROUP BY s.customer_id`, { replacements: { ids: customerIds, date } });
  return new Map(rows.map((r) => [r.customer_id, { bills: Number(r.bills), qty: Number(r.qty) }]));
}

// Stops waiting for a later run that none has picked up yet: CARRIED (not reached) and DELIVERED short
// (qty_owed tanks still to bring; the new stop plans just those).
// Only a customer's latest stop can wait: once the customer is on a later run (picked from the village
// list, delivered, skipped or still pending) the older leftover is settled, so each customer shows once.
const WAITING = () => ({
  [Op.or]: [{ status: 'CARRIED' }, { status: 'DELIVERED', qty_owed: { [Op.gt]: 0 } }],
  id: {
    [Op.notIn]: sequelize.literal('(SELECT carried_from_id FROM delivery_stops WHERE carried_from_id IS NOT NULL)'),
    [Op.in]: sequelize.literal('(SELECT MAX(id) FROM delivery_stops GROUP BY customer_id)'),
  },
});
async function carryover() {
  const stops = await DeliveryStop.findAll({
    where: WAITING(),
    include: [
      customerInclude(),
      { model: DeliveryRun, as: 'run', attributes: ['id', 'run_no', 'run_date', 'shift'] },
    ],
    order: [[{ model: DeliveryRun, as: 'run' }, 'run_date', 'ASC'], ['seq', 'ASC']],
  });
  return { data: stops.map((st) => {
    const plain = st.get({ plain: true });
    flattenPlace(plain.customer);
    if (plain.status === 'DELIVERED') plain.qty_planned = plain.qty_owed;
    return plain;
  }) };
}

async function lockRun(t, id, { open = true } = {}) {
  const run = await DeliveryRun.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
  if (!run) throw AppError.notFound();
  if (open && run.status !== 'OPEN') throw AppError.conflict(`Run ${run.run_no} is ${run.status.toLowerCase()}`, { code: 'RUN_NOT_OPEN' });
  return run;
}

async function lockStop(t, run, stopId) {
  const stop = await DeliveryStop.findOne({ where: { id: v.id(stopId, 'stopId'), run_id: run.id }, transaction: t, lock: t.LOCK.UPDATE });
  if (!stop) throw AppError.notFound();
  return stop;
}

async function retailCustomer(id, t) {
  const c = await Customer.findByPk(id, { transaction: t });
  if (!c || !c.is_active) throw AppError.badRequest(`customer ${id}: not found or inactive`);
  if (c.category !== 'RETAIL') throw AppError.badRequest(`customer ${id}: agents pick up at the plant, they are not delivery stops`);
  return c;
}

// A customer still waiting on another open run must not be queued twice (two trucks, one order)
async function waitingRuns(customerIds, t) {
  if (!customerIds.length) return new Map();
  const rows = await DeliveryStop.findAll({
    where: { customer_id: { [Op.in]: customerIds }, status: 'PENDING' },
    include: [{ model: DeliveryRun, as: 'run', where: { status: 'OPEN' }, attributes: ['id', 'run_no'] }],
    attributes: ['customer_id'], transaction: t,
  });
  return new Map(rows.map((r) => [r.customer_id, r.run]));
}
async function notOnOtherRun(t, customerId, runId) {
  const run = (await waitingRuns([customerId], t)).get(customerId);
  if (run && run.id !== runId) {
    const c = await Customer.findByPk(customerId, { attributes: ['name'], transaction: t });
    throw AppError.conflict(`${c.name} is still waiting on run ${run.run_no}`, { code: 'CUSTOMER_ON_RUN', name: c.name, run_no: run.run_no });
  }
}

async function nextSeq(t, runId) {
  const max = await DeliveryStop.max('seq', { where: { run_id: runId }, transaction: t });
  return (max || 0) + 1;
}

async function createRun(body, ctx) {
  body = body || {};
  const input = {
    run_date: v.date(body.run_date, 'run_date'),
    shift: v.oneOf(body.shift, 'shift', SHIFTS),
    vehicle_id: v.id(body.vehicle_id, 'vehicle_id'),
    driver_id: v.id(body.driver_id, 'driver_id'),
    qty_loaded: v.int(body.qty_loaded, 'qty_loaded', { min: 0, max: 100000 }),
    note: v.str(body.note, 'note', { optional: true }),
  };
  const carryIds = (body.carry_ids == null ? [] : v.arr(body.carry_ids, 'carry_ids', { min: 0, max: 500 })).map((x, i) => v.id(x, `carry_ids[${i}]`));
  const customerIds = (body.customer_ids == null ? [] : v.arr(body.customer_ids, 'customer_ids', { min: 0, max: 500 })).map((x, i) => v.id(x, `customer_ids[${i}]`));
  if (new Set(customerIds).size !== customerIds.length) throw AppError.badRequest('customer_ids: each customer may appear only once');
  // queue_order: the whole route list as arranged in the dialog (ticked or not), saved as each village's queue
  const queueOrder = (body.queue_order == null ? [] : v.arr(body.queue_order, 'queue_order', { min: 0, max: 2000 })).map((x, i) => v.id(x, `queue_order[${i}]`));
  if (new Set(queueOrder).size !== queueOrder.length) throw AppError.badRequest('queue_order: each customer may appear only once');

  const id = await sequelize.transaction(async (t) => {
    const vehicle = await m.Vehicle.findByPk(input.vehicle_id, { transaction: t });
    if (!vehicle || !vehicle.is_active) throw AppError.badRequest('vehicle_id: not found or inactive');
    const driver = await m.Employee.findByPk(input.driver_id, { transaction: t });
    if (!driver || !driver.is_active) throw AppError.badRequest('driver_id: not found or inactive');
    if (!driver.is_driver) throw new AppError(400, 'NOT_DRIVER', 'driver_id: this employee is not ticked as a driver', { field: 'driver_id' });
    // One open trip per truck and per driver: the tanks on the truck are counted per run
    const busy = await DeliveryRun.findOne({
      where: { status: 'OPEN', [Op.or]: [{ vehicle_id: input.vehicle_id }, { driver_id: input.driver_id }] },
      attributes: ['run_no', 'vehicle_id'], transaction: t, lock: t.LOCK.UPDATE,
    });
    if (busy) {
      const code = busy.vehicle_id === input.vehicle_id ? 'VEHICLE_BUSY' : 'DRIVER_BUSY';
      throw AppError.conflict(`${code === 'VEHICLE_BUSY' ? 'This truck' : 'This driver'} is still on run ${busy.run_no}; close it first`, { code, run_no: busy.run_no });
    }

    const runNo = await docNo.next('DR', t, new Date(`${input.run_date}T12:00:00+07:00`));
    const run = await DeliveryRun.create({ ...input, run_no: runNo, status: 'OPEN', created_by: ctx.user.id }, { transaction: t });
    // The loaded tanks leave the plant's full stock: never more than are full and ready
    await tankStock.needFull(t, input.qty_loaded, 'the tanks loaded');
    await tankStock.move(t, ctx, { pool: 'FULL', type: 'LOAD', qty: -input.qty_loaded, refTable: 'delivery_runs', refId: run.id, note: runNo, date: input.run_date });

    const seen = new Set();
    let seq = 0;
    for (const carryId of carryIds) {
      const from = await DeliveryStop.findByPk(carryId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!from) throw AppError.badRequest(`carry_ids: stop ${carryId} is not waiting to be carried`);
      const owed = from.status === 'DELIVERED' && from.qty_owed > 0;
      const taken = await DeliveryStop.count({ where: { carried_from_id: from.id }, transaction: t });
      if (taken) throw AppError.conflict(`carry_ids: stop ${carryId} is already on another run`, { code: 'STOP_TAKEN' });
      // Same rule as the carry-over list: still waiting and the customer's latest stop
      const waiting = await DeliveryStop.count({ where: { ...WAITING(), id: { ...WAITING().id, [Op.eq]: from.id } }, transaction: t });
      if (!waiting) throw AppError.badRequest(`carry_ids: stop ${carryId} is not waiting to be carried`);
      if (seen.has(from.customer_id)) throw AppError.badRequest(`carry_ids: customer ${from.customer_id} appears twice`);
      await retailCustomer(from.customer_id, t);
      await notOnOtherRun(t, from.customer_id, run.id);
      seen.add(from.customer_id);
      seq += 1;
      await DeliveryStop.create({ run_id: run.id, customer_id: from.customer_id, seq, qty_planned: owed ? from.qty_owed : from.qty_planned, carried_from_id: from.id, note: from.note, created_by: ctx.user.id }, { transaction: t });
    }
    for (const customerId of customerIds) {
      if (seen.has(customerId)) continue; // already on the run as a carried stop
      await retailCustomer(customerId, t);
      await notOnOtherRun(t, customerId, run.id);
      seen.add(customerId);
      seq += 1;
      await DeliveryStop.create({ run_id: run.id, customer_id: customerId, seq, created_by: ctx.user.id }, { transaction: t });
    }
    await audit.log(ctx, { action: 'CREATE', table: 'delivery_runs', recordId: run.id, after: { ...run.get({ plain: true }), stops: seq } }, t);
    if (queueOrder.length) await saveQueue(t, queueOrder, ctx);
    return run.id;
  });
  return getRun(id);
}

// Number the customers 1, 2, 3 ... inside each village in the given order; only changed ones are written
async function saveQueue(t, ids, ctx) {
  const rows = await Customer.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'village_id', 'category', 'delivery_seq'], transaction: t, lock: t.LOCK.UPDATE });
  const byId = new Map(rows.map((c) => [c.id, c]));
  const counter = new Map();
  const changed = [];
  for (const id of ids) {
    const c = byId.get(id);
    if (!c || c.category !== 'RETAIL') throw AppError.badRequest(`queue_order: customer ${id} is not a delivery customer`);
    const key = c.village_id || 0;
    const seq = (counter.get(key) || 0) + 1;
    counter.set(key, seq);
    if (c.delivery_seq !== seq) {
      changed.push({ id, before: c.delivery_seq, after: seq });
      await c.update({ delivery_seq: seq }, { transaction: t });
    }
  }
  if (changed.length) await audit.log(ctx, { action: 'QUEUE', table: 'customers', recordId: null, after: { delivery_seq: changed } }, t);
}

// An on-call order or a customer met on the way, added at the end of the queue
async function addStop(runId, body, ctx) {
  body = body || {};
  const customerId = v.id(body.customer_id, 'customer_id');
  const qtyPlanned = v.int(body.qty_planned, 'qty_planned', { optional: true, min: 1, max: 100000 });
  const note = v.str(body.note, 'note', { optional: true });
  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId);
    await retailCustomer(customerId, t);
    const dup = await DeliveryStop.count({ where: { run_id: run.id, customer_id: customerId }, transaction: t });
    if (dup) throw AppError.conflict('This customer is already on the run', { code: 'STOP_EXISTS' });
    await notOnOtherRun(t, customerId, run.id);
    const stop = await DeliveryStop.create({ run_id: run.id, customer_id: customerId, seq: await nextSeq(t, run.id), qty_planned: qtyPlanned, note, created_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'CREATE', table: 'delivery_stops', recordId: stop.id, after: stop }, t);
  });
  return getRun(runId);
}

// Swap a waiting stop with its neighbour so the queue follows the road
async function moveStop(runId, stopId, body) {
  const direction = v.oneOf((body || {}).direction, 'direction', ['up', 'down']);
  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId);
    const stop = await lockStop(t, run, stopId);
    const neighbour = await DeliveryStop.findOne({
      where: { run_id: run.id, seq: direction === 'up' ? { [Op.lt]: stop.seq } : { [Op.gt]: stop.seq } },
      order: [['seq', direction === 'up' ? 'DESC' : 'ASC']],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!neighbour) return;
    const [a, b] = [stop.seq, neighbour.seq];
    await stop.update({ seq: b }, { transaction: t });
    await neighbour.update({ seq: a }, { transaction: t });
  });
  return getRun(runId);
}

// Hand over the water: a sale at the customer's own price, optionally paid on the spot.
// payment.amount may be left out to pay the whole bill.
async function deliver(runId, stopId, body, ctx) {
  body = body || {};
  const paymentBody = body.payment || null;
  // Tanks the customer still wants but the truck could not give: they wait in the carry-over list
  const owed = v.int(body.qty_owed, 'qty_owed', { optional: true, min: 0, max: 100000 }) || null;
  if (paymentBody && !ctx.user.permissions.includes('payments.create')) throw AppError.forbidden('No permission to take payments');

  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId);
    const stop = await lockStop(t, run, stopId);
    if (stop.status !== 'PENDING') throw AppError.conflict(`Stop is ${stop.status.toLowerCase()}`, { code: 'STOP_NOT_PENDING' });

    const input = saleService.parseInput({
      sale_date: run.run_date, shift: run.shift, channel: 'WEEKEND', customer_id: stop.customer_id,
      discount: body.discount, note: body.note, items: body.items, tanks_returned: body.tanks_returned,
    });
    saleService.checkDiscountRight(input, ctx.user);
    const saleId = await saleService.createInTransaction(t, ctx, input, null, { deliveryRunId: run.id });
    // Only what is on the truck can be handed over: full tanks out on this run (this bill included) <= loaded.
    // The run row is locked above, so two stops cannot both take the last tanks.
    const [[onRun]] = await sequelize.query(
      `SELECT COALESCE(SUM(si.qty_total), 0) AS qty, COALESCE(SUM(CASE WHEN s.id = :sale THEN si.qty_total ELSE 0 END), 0) AS this_bill
         FROM sales s JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id
        WHERE s.delivery_run_id = :run AND s.status = 'COMPLETED' AND p.kind IN ('FILL', 'WATER')`,
      { replacements: { run: run.id, sale: saleId }, transaction: t },
    );
    if (Number(onRun.qty) > run.qty_loaded) {
      const left = run.qty_loaded - (Number(onRun.qty) - Number(onRun.this_bill));
      throw AppError.conflict(`Only ${left} full tanks are left on the truck`, { code: 'TRUCK_SHORT', left: Math.max(0, left), field: 'items' });
    }

    if (paymentBody) {
      const sale = await Sale.findByPk(saleId, { transaction: t });
      const amount = paymentBody.amount == null || paymentBody.amount === '' ? sale.grand_total : v.lak(paymentBody.amount, 'payment.amount', { min: 1 });
      if (amount > sale.grand_total) throw AppError.badRequest(`payment.amount: the bill is ${sale.grand_total}`, { field: 'payment.amount' });
      if (amount > 0) {
        const paymentService = require('./paymentService');
        await paymentService.createInTransaction(t, ctx, {
          customer_id: stop.customer_id, method: paymentBody.method, money_account_id: paymentBody.money_account_id,
          transfer_ref: paymentBody.transfer_ref, amount, // a run recorded later: the day the money came in, else the run's own day
          paid_at: paymentBody.paid_at || v.momentOf(run.run_date).toISOString(),
          note: run.run_no, allocations: [{ sale_id: saleId, amount }],
        });
      }
    }
    await saleService.needWalkInPaid(t, saleId);
    await stop.update({ status: 'DELIVERED', sale_id: saleId, done_at: new Date(), qty_owed: owed }, { transaction: t });
    await audit.log(ctx, { action: 'DELIVER', table: 'delivery_stops', recordId: stop.id, after: stop }, t);
  });
  return getRun(runId);
}

async function skip(runId, stopId, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId);
    const stop = await lockStop(t, run, stopId);
    if (stop.status !== 'PENDING') throw AppError.conflict(`Stop is ${stop.status.toLowerCase()}`, { code: 'STOP_NOT_PENDING' });
    await stop.update({ status: 'SKIPPED', skip_reason: reason, done_at: new Date() }, { transaction: t });
    await audit.log(ctx, { action: 'SKIP', table: 'delivery_stops', recordId: stop.id, after: stop }, t);
  });
  return getRun(runId);
}

// Undo a skip while the run is still out (the customer came back home)
async function reopen(runId, stopId, ctx) {
  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId);
    const stop = await lockStop(t, run, stopId);
    if (stop.status !== 'SKIPPED') throw AppError.conflict('Only a skipped stop can be reopened', { code: 'STOP_NOT_SKIPPED' });
    await stop.update({ status: 'PENDING', skip_reason: null, done_at: null }, { transaction: t });
    await audit.log(ctx, { action: 'REOPEN', table: 'delivery_stops', recordId: stop.id, after: stop }, t);
  });
  return getRun(runId);
}

// Pin the stop's house on the map from the phone's GPS (the driver stands at the door). Only the
// customer's lat/lng change, so delivery.manage is enough; any run status, as the house does not move.
function coord(value, field, limit) {
  const s = v.decimal(value, field);
  if (Math.abs(Number(s)) > limit) throw AppError.badRequest(`${field}: out of range`, { field });
  return s;
}
async function pinStop(runId, stopId, body, ctx) {
  const lat = coord((body || {}).lat, 'lat', 90);
  const lng = coord((body || {}).lng, 'lng', 180);
  return sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId, { open: false });
    const stop = await lockStop(t, run, stopId);
    const c = await Customer.findByPk(stop.customer_id, { transaction: t, lock: t.LOCK.UPDATE });
    const before = { lat: c.lat, lng: c.lng };
    await c.update({ lat, lng }, { transaction: t });
    await audit.log(ctx, { action: 'PIN', table: 'customers', recordId: c.id, before, after: { lat: c.lat, lng: c.lng } }, t);
    return { customer_id: c.id, lat: c.lat, lng: c.lng };
  });
}

// Back at the plant: count the full tanks that came back; stops not reached wait for a later run
async function closeRun(runId, body, ctx) {
  const returned = v.int((body || {}).qty_returned_full, 'qty_returned_full', { min: 0, max: 100000 });
  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId);
    if (returned > run.qty_loaded) throw AppError.badRequest(`qty_returned_full: only ${run.qty_loaded} tanks were loaded`, { field: 'qty_returned_full' });
    // Full tanks back = what is still on the truck at most (loaded - handed over on this run's bills)
    const [[given]] = await sequelize.query(
      `SELECT COALESCE(SUM(si.qty_total), 0) AS qty FROM delivery_stops ds
         JOIN sales s ON s.id = ds.sale_id AND s.status = 'COMPLETED'
         JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id AND p.kind IN ('FILL', 'WATER')
        WHERE ds.run_id = :id`,
      { replacements: { id: run.id }, transaction: t },
    );
    const left = run.qty_loaded - Number(given.qty);
    if (returned > left) throw AppError.conflict(`Only ${left} tanks should still be on the truck`, { code: 'BACK_OVER_LEFT', left, field: 'qty_returned_full' });
    const before = run.get({ plain: true });
    const [carried] = await DeliveryStop.update({ status: 'CARRIED' }, { where: { run_id: run.id, status: 'PENDING' }, transaction: t });
    await run.update({ status: 'CLOSED', qty_returned_full: returned, closed_at: new Date() }, { transaction: t });
    await tankStock.move(t, ctx, { pool: 'FULL', type: 'BACK', qty: returned, refTable: 'delivery_runs', refId: run.id, note: run.run_no });
    await audit.log(ctx, { action: 'CLOSE', table: 'delivery_runs', recordId: run.id, before, after: { ...run.get({ plain: true }), carried } }, t);
  });
  return getRun(runId);
}

// A run planned by mistake. Its bills must be voided first; waiting stops are carried, not lost.
async function voidRun(runId, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const run = await lockRun(t, runId, { open: false });
    if (run.status === 'VOID') throw AppError.conflict('Run is already void', { code: 'ALREADY_VOID' });
    const delivered = await DeliveryStop.count({ where: { run_id: run.id, status: 'DELIVERED' }, transaction: t });
    if (delivered) throw AppError.conflict('Void the bills of this run first', { code: 'HAS_SALES' });
    const before = run.get({ plain: true });
    await DeliveryStop.update({ status: 'CARRIED' }, { where: { run_id: run.id, status: 'PENDING' }, transaction: t });
    await tankStock.reverse(t, ctx, 'delivery_runs', run.id, `void ${run.run_no}`);
    await run.update({ status: 'VOID', note: [run.note, `VOID: ${reason}`].filter(Boolean).join(' · ').slice(0, 255) }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'delivery_runs', recordId: run.id, before, after: run }, t);
  });
  return getRun(runId);
}

// Tanks handed over per stop: the FILL/WATER lines of its sale (caps and other goods are not tanks)
async function tanksBySale(saleIds) {
  if (!saleIds.length) return new Map();
  const rows = await SaleItem.findAll({
    attributes: ['sale_id', [sequelize.fn('SUM', sequelize.col('qty_total')), 'qty']],
    where: { sale_id: { [Op.in]: saleIds } },
    include: [{ model: Product, as: 'product', attributes: [], where: { kind: { [Op.in]: ['FILL', 'WATER'] } } }],
    group: ['sale_id'],
    raw: true,
  });
  return new Map(rows.map((r) => [Number(r.sale_id), Number(r.qty)]));
}

// Empties taken back per stop: the RETURN tank movements of its sale
async function emptiesBySale(saleIds) {
  if (!saleIds.length) return new Map();
  const rows = await m.TankMovement.findAll({
    attributes: ['sale_id', [sequelize.fn('SUM', sequelize.col('qty')), 'qty']],
    where: { sale_id: { [Op.in]: saleIds }, type: 'RETURN' },
    group: ['sale_id'],
    raw: true,
  });
  return new Map(rows.map((r) => [Number(r.sale_id), -Number(r.qty)]));
}

async function getRun(id) {
  const run = await DeliveryRun.findByPk(v.id(id, 'id'), {
    include: [
      { model: m.Vehicle, as: 'vehicle', attributes: ['id', 'plate_no', 'name'] },
      { model: m.Employee, as: 'driver', attributes: ['id', 'code', 'nickname'] },
      { model: m.User, as: 'creator', attributes: ['id', 'username'] },
      {
        model: DeliveryStop, as: 'stops',
        include: [
          customerInclude(),
          { model: Sale, as: 'sale', attributes: ['id', 'sale_no', 'grand_total', 'paid_amount', 'balance_due', 'payment_status', 'status'] },
          { model: DeliveryStop, as: 'carriedFrom', attributes: ['id', 'run_id', 'skip_reason'], include: [{ model: DeliveryRun, as: 'run', attributes: ['run_no', 'run_date'] }] },
        ],
      },
    ],
    order: [[{ model: DeliveryStop, as: 'stops' }, 'seq', 'ASC']],
  });
  if (!run) throw AppError.notFound();
  const plain = run.get({ plain: true });
  const saleIds = plain.stops.filter((s) => s.sale_id).map((s) => Number(s.sale_id));
  const tanks = await tanksBySale(saleIds);
  const empties = await emptiesBySale(saleIds);
  // Read only: water tanks on each waiting customer's last bill before the run's day (the driver's "usual" amount)
  const waitingIds = plain.stops.filter((s) => s.status === 'PENDING').map((s) => s.customer_id);
  const usual = await lastWaterQty([...new Set(waitingIds)], plain.run_date);
  const usualOf = new Map([...usual].map(([k, n]) => [Number(k), n]));
  const count = (status) => plain.stops.filter((s) => s.status === status).length;
  let delivered = 0;
  let billed = 0;
  let collected = 0;
  let emptiesBack = 0;
  for (const s of plain.stops) {
    flattenPlace(s.customer);
    s.tanks = s.sale_id ? tanks.get(Number(s.sale_id)) || 0 : 0;
    s.empties = s.sale_id ? empties.get(Number(s.sale_id)) || 0 : 0;
    s.last_qty = s.status === 'PENDING' ? usualOf.get(Number(s.customer_id)) ?? null : null;
    if (s.sale) {
      delivered += s.tanks;
      emptiesBack += s.empties;
      billed += s.sale.grand_total;
      collected += s.sale.paid_amount;
    }
  }
  plain.summary = {
    stops: plain.stops.length, pending: count('PENDING'), delivered_stops: count('DELIVERED'), skipped: count('SKIPPED'), carried: count('CARRIED'),
    tanks_delivered: delivered, billed, collected, unpaid: billed - collected,
    // Tanks that should still be on the truck; after closing, the gap between this and qty_returned_full
    tanks_left: plain.qty_loaded - delivered,
    // Empty plant tanks the driver took back on this run (should be on the truck when it returns)
    empties_returned: emptiesBack,
  };
  return plain;
}

async function listRuns(query, { limit, offset }) {
  const where = {};
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.run_date = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  const status = v.oneOf(query.status, 'status', ['OPEN', 'CLOSED', 'VOID'], { optional: true });
  if (status) where.status = status;
  // one driver's or one truck's runs (the run list filters; the open-run form reads a driver's last truck)
  const driverId = v.id(query.driver_id, 'driver_id', { optional: true });
  if (driverId) where.driver_id = driverId;
  const vehicleId = v.id(query.vehicle_id, 'vehicle_id', { optional: true });
  if (vehicleId) where.vehicle_id = vehicleId;

  const { rows, count } = await DeliveryRun.findAndCountAll({
    where,
    include: [
      { model: m.Vehicle, as: 'vehicle', attributes: ['id', 'plate_no', 'name'] },
      { model: m.Employee, as: 'driver', attributes: ['id', 'nickname'] },
    ],
    order: [['run_date', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
    distinct: true,
  });
  const ids = rows.map((r) => r.id);
  const counts = ids.length ? await DeliveryStop.findAll({
    attributes: ['run_id', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
    where: { run_id: { [Op.in]: ids } },
    group: ['run_id', 'status'],
    raw: true,
  }) : [];
  const data = rows.map((r) => {
    const mine = counts.filter((c) => c.run_id === r.id);
    const n = (st) => Number((mine.find((c) => c.status === st) || {}).n || 0);
    return { ...r.get({ plain: true }), stop_counts: { total: mine.reduce((s, c) => s + Number(c.n), 0), pending: n('PENDING'), delivered: n('DELIVERED'), skipped: n('SKIPPED'), carried: n('CARRIED') } };
  });
  return { rows: data, count };
}

module.exports = { routeOptions, routeCustomers, carryover, createRun, addStop, moveStop, deliver, skip, reopen, pinStop, closeRun, voidRun, getRun, listRuns };
