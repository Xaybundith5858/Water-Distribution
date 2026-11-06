// One sale = one pickup, delivery or counter sale. Agents' FILL tanks draw from the month's free
// entitlement first; only the rest is charged. Prices come from priceService, never the request.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');
const { priceFor } = require('./priceService');
const bonus = require('./bonusService');

const { sequelize, Sale, SaleItem, Customer, Product, BonusPeriod } = m;
const SHIFTS = ['MORNING', 'EVENING', 'EXTRA'];
const CHANNELS = ['AGENT', 'WEEKEND', 'VILLAGE'];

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
    sale_date: v.date(body.sale_date, 'sale_date'),
    shift: v.oneOf(body.shift, 'shift', SHIFTS),
    channel: v.oneOf(body.channel, 'channel', CHANNELS),
    customer_id: v.id(body.customer_id, 'customer_id'),
    discount: v.lak(body.discount, 'discount', { optional: true }) ?? 0,
    note: v.str(body.note, 'note', { optional: true }),
    items,
  };
}

// Works out lines and totals. With lock=true it locks the bonus period row for the caller's transaction.
async function buildLines(input, t, { lock }) {
  const customer = await Customer.findByPk(input.customer_id, { transaction: t });
  if (!customer || !customer.is_active) throw AppError.badRequest('customer_id: not found or inactive');
  if ((input.channel === 'AGENT') !== (customer.category === 'AGENT')) {
    throw AppError.badRequest('channel: AGENT sales are for agents only, and agents buy through the AGENT channel');
  }

  const period = customer.category === 'AGENT' ? await bonus.openPeriodFor(customer.id, input.sale_date, t, lock) : null;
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
  if (input.discount > subtotal) throw AppError.badRequest('discount: cannot exceed the subtotal');
  const total = subtotal - input.discount;
  return {
    customer, period, lines, bonusUsed,
    bonus: period ? { period: period.period, entitled_qty: period.entitled_qty, used_before: period.used_qty, used_now: bonusUsed, left_after: bonusLeft } : null,
    totals: { subtotal, discount: input.discount, total, deposit_amount: 0, grand_total: total },
  };
}

const view = (built) => ({
  bonus: built.bonus,
  bonus_missing: built.customer.category === 'AGENT' && !built.period,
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
  const id = await sequelize.transaction((t) => createInTransaction(t, ctx, input, (body || {}).payment || null));
  return get(id, ctx.user);
}

// Saves a parsed sale (and an optional pay-now payment) inside the caller's transaction; returns the sale id.
// deliveryRunId links the bill to the delivery run it was handed over on.
async function createInTransaction(t, ctx, input, paymentInput, { deliveryRunId = null } = {}) {
  // Required lazily to avoid a require cycle (paymentService allocates against sales)
  const paymentService = require('./paymentService');
  const built = await buildLines(input, t, { lock: true });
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
  await ledger.adjustCustomerBalance(t, input.customer_id, built.totals.grand_total);
  await audit.log(ctx, { action: 'CREATE', table: 'sales', recordId: sale.id, after: { ...sale.get({ plain: true }), lines: view(built).lines } }, t);

  if (paymentInput) {
    await paymentService.createInTransaction(t, ctx, {
      ...paymentInput,
      customer_id: input.customer_id,
      paid_at: paymentInput.paid_at || new Date().toISOString(),
      allocations: [{ sale_id: sale.id, amount: paymentInput.amount }],
    });
  }
  return sale.id;
}

async function voidSale(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const sale = await Sale.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE, include: [{ model: SaleItem, as: 'items' }] });
    if (!sale) throw AppError.notFound();
    if (sale.status === 'VOID') throw AppError.conflict('Sale is already void');
    if (sale.paid_amount > 0) throw AppError.conflict('Void the payments on this sale first', { code: 'HAS_PAYMENTS' });
    const before = sale.get({ plain: true });

    for (const item of sale.items) {
      const product = await Product.findByPk(item.product_id, { transaction: t });
      if (product.track_stock) {
        await ledger.moveStock(t, ctx, { productId: item.product_id, qty: item.qty_total, type: 'VOID', refTable: 'sales', refId: sale.id, note: `void ${sale.sale_no}` });
      }
      if (item.free_reason === 'BONUS' && item.bonus_period_id) {
        const period = await BonusPeriod.findByPk(item.bonus_period_id, { transaction: t, lock: t.LOCK.UPDATE });
        await period.decrement('used_qty', { by: item.qty_free, transaction: t });
      }
    }
    await ledger.adjustCustomerBalance(t, sale.customer_id, -sale.balance_due);
    // A delivered stop goes back to the queue: still to visit on an open run, carried on a closed one
    const stop = await m.DeliveryStop.findOne({ where: { sale_id: sale.id }, transaction: t, lock: t.LOCK.UPDATE });
    if (stop) {
      const run = await m.DeliveryRun.findByPk(stop.run_id, { transaction: t });
      await stop.update({ status: run.status === 'OPEN' ? 'PENDING' : 'CARRIED', sale_id: null, done_at: null }, { transaction: t });
    }
    await sale.update({ status: 'VOID', void_reason: reason, voided_at: new Date(), voided_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'sales', recordId: sale.id, before, after: sale }, t);
  });
  return get(id, ctx.user);
}

// Without records.viewAll a user sees only what they recorded
const ownScope = (user) => (user.permissions.includes('records.viewAll') ? {} : { created_by: user.id });

async function get(id, user) {
  const sale = await Sale.findOne({
    where: { id: v.id(id, 'id'), ...ownScope(user) },
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'code', 'name', 'category', 'phone', 'balance_due'] },
      { model: SaleItem, as: 'items', include: [{ model: Product, as: 'product', attributes: ['id', 'code', 'name', 'unit'] }] },
      { model: m.PaymentAllocation, as: 'allocations', include: [{ model: m.Payment, attributes: ['id', 'payment_no', 'paid_at', 'method', 'status'] }] },
      { model: m.User, as: 'creator', attributes: ['id', 'username'] },
    ],
    order: [[{ model: SaleItem, as: 'items' }, 'id', 'ASC']],
  });
  if (!sale) throw AppError.notFound();
  return sale;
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
  return Sale.findAndCountAll({
    where,
    include: [{ model: Customer, as: 'customer', attributes: ['id', 'code', 'name'] }],
    order: [['sale_date', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
}

module.exports = { create, createInTransaction, parseInput, checkDiscountRight, quote, voidSale, get, list, paymentStatus, ownScope };
