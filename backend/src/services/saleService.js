// One sale = one pickup, delivery or counter sale. Agents' FILL tanks draw from the month's free
// entitlement first; only the rest is charged. Prices come from priceService, never the request.
// Water (kind WATER) goes out in the plant's tanks: the customer hands back empties (tanks_returned,
// default = swap up to the tanks they hold). Customers marked deposit_required pay the deposit for each extra tank they keep.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');
const { priceFor } = require('./priceService');
const bonus = require('./bonusService');
const tankStock = require('./tankStockService');

const { sequelize, Sale, SaleItem, Customer, Product, BonusPeriod, TankMovement, CompanySetting } = m;
const SHIFTS = ['MORNING', 'EVENING', 'EXTRA'];
const CHANNELS = ['AGENT', 'WEEKEND', 'VILLAGE'];
const WALK_IN = 'C0000'; // the shared "general customer"

function parseInput(body) {
  const items = v.arr(body.items, 'items', { max: 20 }).map((it, i) => {
    const qty = v.int(it.qty, `items[${i}].qty`, { min: 1, max: 100000 });
    return {
      product_id: v.id(it.product_id, `items[${i}].product_id`),
      qty,
      gift_qty: v.int(it.gift_qty, `items[${i}].gift_qty`, { optional: true, min: 0, max: qty }) ?? 0,
    };
  });
  const ids = items.map((i) => i.product_id);
  if (new Set(ids).size !== ids.length) throw AppError.badRequest('items: each product may appear only once');
  return {
    sale_date: v.date(body.sale_date, 'sale_date', { notFuture: true }),
    shift: v.oneOf(body.shift, 'shift', SHIFTS),
    channel: v.oneOf(body.channel, 'channel', CHANNELS),
    customer_id: v.id(body.customer_id, 'customer_id'),
    discount: v.lak(body.discount, 'discount', { optional: true }) ?? 0,
    tanks_returned: v.int(body.tanks_returned, 'tanks_returned', { optional: true, min: 0, max: 100000 }),
    note: v.str(body.note, 'note', { optional: true }),
    items,
  };
}

// Works out lines and totals. With lock=true it locks the bonus period row for the caller's transaction.
async function buildLines(input, t, { lock, ctx }) {
  const customer = await Customer.findByPk(input.customer_id, { transaction: t, ...(lock && t && { lock: t.LOCK.UPDATE }) });
  if (!customer || !customer.is_active) throw AppError.badRequest('customer_id: not found or inactive');
  if ((input.channel === 'AGENT') !== (customer.category === 'AGENT')) {
    throw AppError.badRequest('channel: AGENT sales are for agents only, and agents buy through the AGENT channel');
  }

  // Agents: the month's free tanks are worked out on their first bill of the month (saved only when the bill is)
  const period = customer.category === 'AGENT' ? await bonus.periodForSale(customer, input.sale_date, t, { create: lock, ctx }) : null;
  let bonusLeft = period ? period.entitled_qty - period.used_qty : 0;
  let bonusUsed = 0;
  const lines = [];

  for (const it of input.items) {
    const product = await Product.findByPk(it.product_id, { transaction: t });
    if (!product || !product.is_active || !product.is_sellable) throw AppError.badRequest(`product ${it.product_id}: not sellable`);
    const price = await priceFor(customer.id, product, input.sale_date, t);

    const bonusQty = product.kind === 'FILL' ? Math.min(bonusLeft, it.qty - it.gift_qty) : 0;
    bonusLeft -= bonusQty;
    bonusUsed += bonusQty;
    if (bonusQty > 0) {
      lines.push({ product, product_id: product.id, qty_total: bonusQty, qty_free: bonusQty, qty_charged: 0, unit_price: price, line_total: 0, free_reason: 'BONUS', bonus_period_id: period.id });
    }
    const rest = it.qty - bonusQty;
    if (rest > 0) {
      const charged = rest - it.gift_qty;
      if (charged > 0 && price === 0) throw AppError.conflict(`No price set for "${product.name}" for this customer`, { code: 'PRICE_NOT_SET', product_id: product.id });
      lines.push({ product, product_id: product.id, qty_total: rest, qty_free: it.gift_qty, qty_charged: charged, unit_price: price, line_total: charged * price, free_reason: it.gift_qty > 0 ? 'GIFT' : null, bonus_period_id: null });
    }
  }

  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  if (input.discount > subtotal) throw AppError.badRequest('discount: cannot exceed the subtotal', { code: 'DISCOUNT_OVER', field: 'discount' });
  const total = subtotal - input.discount;
  const tanks = await tankSwap(customer, lines, input.tanks_returned, t);
  // Agents: their own tanks left at the plant before and after this pickup (below zero = a drop-off not recorded)
  const take = lines.filter((l) => l.product.kind === 'FILL').reduce((s, l) => s + l.qty_total, 0);
  // ready = washed and full of the stored ones (the rest are not washed yet)
  const stored = customer.category === 'AGENT' ? { before: customer.tanks_stored, take, after: customer.tanks_stored - take, ready: customer.tanks_ready } : null;
  return {
    customer, period, lines, bonusUsed, tanks, stored,
    bonus: period ? { period: period.period, entitled_qty: period.entitled_qty, used_before: period.used_qty, used_now: bonusUsed, left_after: bonusLeft } : null,
    totals: { subtotal, discount: input.discount, total, deposit_amount: tanks ? tanks.deposit : 0, grand_total: total + (tanks ? tanks.deposit : 0) },
  };
}

// Plant tanks going out with water and empties coming back. null when the bill has no water and no empties.
async function tankSwap(customer, lines, returnedInput, t) {
  const out = lines.filter((l) => l.product.kind === 'WATER').reduce((s, l) => s + l.qty_total, 0);
  if (!out && !returnedInput) return null;
  if (customer.category === 'AGENT') throw AppError.badRequest('tanks_returned: agents use their own tanks');
  // Default: swap as many empties as the customer holds; tanks beyond that are new tanks left with them
  const returned = returnedInput ?? Math.min(out, customer.tanks_held);
  // Empties back come from what the customer held before this bill: the full tanks just handed over are not empties
  if (returned > customer.tanks_held) throw AppError.conflict(`The customer holds only ${customer.tanks_held} of our tanks`, { code: 'TANKS_NOT_HELD', held: customer.tanks_held });
  const net = out - returned;
  const heldAfter = customer.tanks_held + net;
  if (heldAfter < 0) throw AppError.conflict(`The customer holds only ${customer.tanks_held} of our tanks`, { code: 'TANKS_NOT_HELD', held: customer.tanks_held });
  let rate = 0;
  let deposit = 0;
  if (customer.deposit_required) {
    // Extra tanks given back by a deposit customer are a refund, done from the customer's tanks
    if (net < 0) throw AppError.conflict('Take back extra tanks with a deposit refund', { code: 'USE_TANK_RETURN' });
    const settings = await CompanySetting.findOne({ order: [['id', 'ASC']], transaction: t });
    rate = settings ? settings.tank_deposit_amount : 0;
    deposit = net * rate;
  }
  return { out, returned, net, held_before: customer.tanks_held, held_after: heldAfter, deposit_rate: rate, deposit };
}

const view = (built) => ({
  bonus: built.bonus,
  tanks: built.tanks,
  stored: built.stored,
  totals: built.totals,
  lines: built.lines.map(({ product, ...l }) => ({ ...l, product_code: product.code, product_name: product.name })),
});

// Discounts and free gifts lower the set price, so they need sales.discount (staff cannot change prices)
function checkDiscountRight(input, user) {
  const lowers = input.discount > 0 || input.items.some((i) => i.gift_qty > 0);
  if (lowers && !user.permissions.includes('sales.discount')) throw AppError.forbidden('No permission to give a discount or free tanks');
}

async function quote(body, user) {
  const input = parseInput(body || {});
  checkDiscountRight(input, user);
  return view(await buildLines(input, undefined, { lock: false }));
}

function paymentStatus(paid, grand) {
  if (paid <= 0) return 'UNPAID';
  return paid >= grand ? 'PAID' : 'PARTIAL';
}

async function create(body, ctx) {
  const input = parseInput(body || {});
  checkDiscountRight(input, ctx.user);
  const id = await sequelize.transaction(async (t) => {
    const saleId = await createInTransaction(t, ctx, input, (body || {}).payment || null);
    await needWalkInPaid(t, saleId);
    return saleId;
  });
  return withBonusNote(await get(id, ctx.user), ctx.bonusCapped);
}

// The shared walk-in customer pays at once: a debt under that name could never be collected from anyone
async function needWalkInPaid(t, saleId) {
  const sale = await Sale.findByPk(saleId, { include: [{ model: Customer, as: 'customer', attributes: ['code'] }], transaction: t });
  if (sale.customer.code === WALK_IN && sale.balance_due > 0) throw AppError.conflict('The walk-in customer cannot owe: pick or add the customer', { code: 'WALKIN_DEBT', field: 'customer_id' });
}

// Saves a parsed sale (and an optional pay-now payment) inside the caller's transaction; returns the sale id.
// deliveryRunId links the bill to the delivery run it was handed over on.
async function createInTransaction(t, ctx, input, paymentInput, { deliveryRunId = null } = {}) {
  // Required lazily to avoid a require cycle (paymentService allocates against sales)
  const paymentService = require('./paymentService');
  const built = await buildLines(input, t, { lock: true, ctx });
  const saleNo = await docNo.next('SL', t, new Date(`${input.sale_date}T12:00:00+07:00`));
  const sale = await Sale.create({
    sale_no: saleNo, sale_date: input.sale_date, shift: input.shift, channel: input.channel,
    customer_id: input.customer_id, delivery_run_id: deliveryRunId, ...built.totals, paid_amount: 0, balance_due: built.totals.grand_total,
    payment_status: paymentStatus(0, built.totals.grand_total), status: 'COMPLETED', note: input.note, created_by: ctx.user.id,
  }, { transaction: t });

  for (const line of built.lines) {
    const { product, ...row } = line;
    await SaleItem.create({ ...row, sale_id: sale.id }, { transaction: t });
    if (product.track_stock) {
      await ledger.moveStock(t, ctx, { productId: product.id, qty: -line.qty_total, type: 'SALE', refTable: 'sales', refId: sale.id, note: saleNo });
    }
  }
  if (built.bonusUsed > 0) await built.period.increment('used_qty', { by: built.bonusUsed, transaction: t });
  // a bill for a month whose next month's free tanks were already worked out changes that month
  const charged = built.lines.filter((l) => l.product.kind === 'FILL').reduce((s, l) => s + l.qty_charged, 0);
  const capped = await bonus.recheckNextMonth(built.customer, input.sale_date, charged, t, ctx);
  if (capped && ctx) ctx.bonusCapped = capped;
  if (built.tanks) await recordTanks(t, ctx, built.customer, sale, built.tanks);
  await tankStock.forSale(t, ctx, { customer: built.customer, lines: built.lines, sale, fromTruck: !!deliveryRunId });
  await ledger.adjustCustomerBalance(t, input.customer_id, built.totals.grand_total);
  await audit.log(ctx, { action: 'CREATE', table: 'sales', recordId: sale.id, after: { ...sale.get({ plain: true }), lines: view(built).lines } }, t);

  if (paymentInput) {
    await paymentService.createInTransaction(t, ctx, {
      ...paymentInput,
      customer_id: input.customer_id,
      // a back-dated bill paid on the spot was paid that day, so its money counts in that month
      paid_at: paymentInput.paid_at || v.momentOf(input.sale_date).toISOString(),
      allocations: [{ sale_id: sale.id, amount: paymentInput.amount }],
    });
  }
  return sale.id;
}

// Opening debt (ໜີ້ຍົກມາ): what the customer owed before the system started. A bill without items whose
// amount is opening_amount: owed and paid like any bill (FIFO), but not revenue (total 0). Void it like a sale.
async function createOpening(body, ctx) {
  const b = body || {};
  const customerId = v.id(b.customer_id, 'customer_id');
  const saleDate = v.date(b.sale_date, 'sale_date', { notFuture: true });
  const amount = v.lak(b.amount, 'amount', { min: 1 });
  const note = v.str(b.note, 'note', { optional: true });
  const id = await sequelize.transaction(async (t) => {
    const customer = await Customer.findByPk(customerId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!customer || !customer.is_active) throw AppError.badRequest('customer_id: not found or inactive');
    if (customer.code === WALK_IN) throw AppError.conflict('The walk-in customer cannot owe', { code: 'WALKIN_DEBT', field: 'customer_id' });
    const no = await docNo.next('OB', t, new Date(`${saleDate}T12:00:00+07:00`));
    const sale = await Sale.create({
      sale_no: no, sale_date: saleDate, shift: 'MORNING', channel: customer.category === 'AGENT' ? 'AGENT' : 'VILLAGE',
      customer_id: customer.id, subtotal: 0, discount: 0, total: 0, deposit_amount: 0, opening_amount: amount, grand_total: amount,
      paid_amount: 0, balance_due: amount, payment_status: 'UNPAID', status: 'COMPLETED', note, created_by: ctx.user.id,
    }, { transaction: t });
    await ledger.adjustCustomerBalance(t, customer.id, amount);
    await audit.log(ctx, { action: 'CREATE', table: 'sales', recordId: sale.id, after: sale }, t);
    return sale.id;
  });
  return get(id, ctx.user);
}

async function recordTanks(t, ctx, customer, sale, tanks) {
  const base = { moved_at: new Date(), customer_id: customer.id, sale_id: sale.id, note: sale.sale_no, created_by: ctx.user.id };
  if (tanks.out) await TankMovement.create({ ...base, type: 'OUT', qty: tanks.out, deposit_amount: tanks.deposit }, { transaction: t });
  if (tanks.returned) await TankMovement.create({ ...base, type: 'RETURN', qty: -tanks.returned, deposit_amount: 0 }, { transaction: t });
  await customer.update({ tanks_held: tanks.held_after, deposit_balance: customer.deposit_balance + tanks.deposit }, { transaction: t });
}

// Undo a voided bill's tanks; refused when those tanks or that deposit were already handed back
async function reverseTanks(t, ctx, sale) {
  const moves = await TankMovement.findAll({ where: { sale_id: sale.id }, transaction: t });
  if (!moves.length) return;
  const qty = moves.reduce((s, x) => s + x.qty, 0);
  const deposit = moves.reduce((s, x) => s + x.deposit_amount, 0);
  if (!qty && !deposit) return;
  const customer = await Customer.findByPk(sale.customer_id, { transaction: t, lock: t.LOCK.UPDATE });
  if (customer.tanks_held - qty < 0 || customer.deposit_balance - deposit < 0) {
    throw AppError.conflict('The tanks or deposit of this bill were already returned', { code: 'TANKS_ALREADY_RETURNED' });
  }
  await TankMovement.create({ moved_at: new Date(), customer_id: customer.id, sale_id: sale.id, type: 'ADJUST', qty: -qty, deposit_amount: -deposit, note: `void ${sale.sale_no}`, created_by: ctx.user.id }, { transaction: t });
  await customer.update({ tanks_held: customer.tanks_held - qty, deposit_balance: customer.deposit_balance - deposit }, { transaction: t });
}

// Read only: the next month's free tanks could not drop to the new figure (already handed over)
function withBonusNote(sale, capped) {
  if (capped) sale.setDataValue('bonus_capped', capped);
  return sale;
}

async function voidSale(id, body, ctx) {
  let capped = null;
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const sale = await Sale.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE, include: [{ model: SaleItem, as: 'items' }] });
    if (!sale) throw AppError.notFound();
    if (sale.status === 'VOID') throw AppError.conflict('Sale is already void', { code: 'ALREADY_VOID' });
    if (sale.paid_amount > 0) throw AppError.conflict('Void the payments on this sale first', { code: 'HAS_PAYMENTS' });
    const before = sale.get({ plain: true });
    // Voiding gives back what the bill moved; refused when those tanks were used since (e.g. its empties washed)
    const customerRow = await Customer.findByPk(sale.customer_id, { transaction: t });
    const tankSnap = await tankStock.snapshot(t, { agentIds: customerRow.category === 'AGENT' ? [customerRow.id] : [], plant: true });

    let charged = 0;
    for (const item of sale.items) {
      const product = await Product.findByPk(item.product_id, { transaction: t });
      if (product.kind === 'FILL') charged += item.qty_charged;
      if (product.track_stock) {
        await ledger.moveStock(t, ctx, { productId: item.product_id, qty: item.qty_total, type: 'VOID', refTable: 'sales', refId: sale.id, note: `void ${sale.sale_no}` });
      }
      if (item.free_reason === 'BONUS' && item.bonus_period_id) {
        const period = await BonusPeriod.findByPk(item.bonus_period_id, { transaction: t, lock: t.LOCK.UPDATE });
        await period.decrement('used_qty', { by: item.qty_free, transaction: t });
      }
    }
    await reverseTanks(t, ctx, sale);
    await tankStock.reverse(t, ctx, 'sales', sale.id, `void ${sale.sale_no}`, { guard: false });
    await tankStock.notWorse(t, tankSnap);
    await ledger.adjustCustomerBalance(t, sale.customer_id, -sale.balance_due);
    // A delivered stop goes back to the queue: still to visit on an open run, carried on a closed one
    const stop = await m.DeliveryStop.findOne({ where: { sale_id: sale.id }, transaction: t, lock: t.LOCK.UPDATE });
    if (stop) {
      const run = await m.DeliveryRun.findByPk(stop.run_id, { transaction: t });
      await stop.update({ status: run.status === 'OPEN' ? 'PENDING' : 'CARRIED', sale_id: null, done_at: null, qty_owed: null }, { transaction: t });
    }
    await sale.update({ status: 'VOID', void_reason: reason, voided_at: new Date(), voided_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'sales', recordId: sale.id, before, after: sale }, t);
    capped = await bonus.recheckNextMonth(customerRow, sale.sale_date, -charged, t, ctx);
  });
  return withBonusNote(await get(id, ctx.user), capped);
}

// Without records.viewAll a user sees only what they recorded
const ownScope = (user) => (user.permissions.includes('records.viewAll') ? {} : { created_by: user.id });

async function get(id, user) {
  const sale = await Sale.findOne({
    where: { id: v.id(id, 'id'), ...ownScope(user) },
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'code', 'name', 'category', 'phone', 'balance_due', 'tanks_held', 'tanks_stored'] },
      { model: SaleItem, as: 'items', include: [{ model: Product, as: 'product', attributes: ['id', 'code', 'name', 'unit'] }] },
      { model: m.PaymentAllocation, as: 'allocations', include: [{ model: m.Payment, attributes: ['id', 'payment_no', 'paid_at', 'method', 'status'] }] },
      { model: m.User, as: 'creator', attributes: ['id', 'username'] },
    ],
    order: [[{ model: SaleItem, as: 'items' }, 'id', 'ASC']],
  });
  if (!sale) throw AppError.notFound();
  // Read only, for the slip: the plant's tanks this bill sent out and the empties it took back
  const moves = await TankMovement.findAll({ where: { sale_id: sale.id }, attributes: ['type', 'qty'] });
  const sum = (type) => moves.filter((mv) => mv.type === type).reduce((a, mv) => a + Math.abs(mv.qty), 0);
  sale.setDataValue('tanks', { out: sum('OUT'), returned: sum('RETURN') });
  return sale;
}

// Read only: water tanks on each bill (FILL and WATER lines): all that went out, the charged ones, and the free
// ones (bonus or gift). Opening-balance bills have no lines, so no tanks.
async function waterTanks(saleIds) {
  const out = new Map();
  if (!saleIds.length) return out;
  const rows = await sequelize.query(
    `SELECT si.sale_id, SUM(si.qty_total) AS total, SUM(si.qty_charged) AS charged, SUM(si.qty_free) AS free
       FROM sale_items si JOIN products p ON p.id = si.product_id AND p.kind IN ('FILL', 'WATER')
      WHERE si.sale_id IN (:ids) GROUP BY si.sale_id`,
    { replacements: { ids: saleIds }, type: sequelize.QueryTypes.SELECT },
  );
  for (const r of rows) out.set(Number(r.sale_id), { total: Number(r.total), charged: Number(r.charged), free: Number(r.free) });
  return out;
}

async function list(query, user, { limit, offset }) {
  const where = { ...ownScope(user) };
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.sale_date = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  if (query.channel) where.channel = v.oneOf(query.channel, 'channel', CHANNELS);
  if (query.shift) where.shift = v.oneOf(query.shift, 'shift', SHIFTS);
  if (query.customer_id) where.customer_id = v.id(query.customer_id, 'customer_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['PENDING', 'COMPLETED', 'VOID']);
  if (query.payment_status) where.payment_status = v.oneOf(query.payment_status, 'payment_status', ['UNPAID', 'PARTIAL', 'PAID']);
  const res = await Sale.findAndCountAll({
    where,
    include: [{ model: Customer, as: 'customer', attributes: ['id', 'code', 'name'] }],
    order: [['sale_date', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
  const tanks = await waterTanks(res.rows.map((r) => r.id));
  const none = { total: 0, charged: 0, free: 0 };
  return { count: res.count, rows: res.rows.map((r) => ({ ...r.toJSON(), tanks: tanks.get(r.id) || none })) };
}

module.exports = { create, needWalkInPaid, createOpening, createInTransaction, parseInput, checkDiscountRight, quote, voidSale, get, list, paymentStatus, ownScope };
