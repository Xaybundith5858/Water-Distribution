// Money received from a customer. It lands in one money account (a person's cash or a bank
// account) and is allocated to that customer's open sales, oldest first unless given explicitly.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');
const { priceFor } = require('./priceService');
const { paymentStatus, ownScope } = require('./saleService');

const { sequelize, Payment, PaymentAllocation, Sale, Customer, Product, MoneyAccount } = m;
// Cash goes into a cash account and a transfer (QR) into a bank account: otherwise the cash in hand and the bank both
// stop matching the system (2026-12-31; replaces "any account for any method" of 2026-11-06)

function parseInput(body) {
  return {
    customer_id: v.id(body.customer_id, 'customer_id'),
    paid_at: v.datetime(body.paid_at, 'paid_at', { optional: true, notFuture: true }) || new Date(),
    amount: v.lak(body.amount, 'amount', { optional: true, min: 1 }),
    tank_count: v.int(body.tank_count, 'tank_count', { optional: true, min: 1, max: 100000 }),
    method: v.oneOf(body.method, 'method', ['CASH', 'TRANSFER']),
    money_account_id: v.id(body.money_account_id, 'money_account_id'),
    transfer_ref: v.str(body.transfer_ref, 'transfer_ref', { optional: true, max: 80 }),
    note: v.str(body.note, 'note', { optional: true }),
    allocations: body.allocations == null ? null : v.arr(body.allocations, 'allocations', { max: 200 }).map((a, i) => ({
      sale_id: v.id(a.sale_id, `allocations[${i}].sale_id`),
      amount: v.lak(a.amount, `allocations[${i}].amount`, { min: 1 }),
    })),
  };
}

// Agents pay "for N tanks": the amount is N x their current FILL price
async function amountForTanks(customerId, tankCount, onDate, t) {
  const fill = await Product.findOne({ where: { kind: 'FILL', is_active: true, is_sellable: true }, order: [['id', 'ASC']], transaction: t });
  if (!fill) throw AppError.conflict('No active FILL product to price the tanks', { code: 'SETUP_MISSING' });
  const price = await priceFor(customerId, fill, onDate, t);
  if (price === 0) throw AppError.conflict(`No price set for "${fill.name}" for this customer`, { code: 'PRICE_NOT_SET' });
  return tankCount * price;
}

const vientianeDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(d);

async function createInTransaction(t, ctx, body) {
  const input = parseInput(body);
  const customer = await Customer.findByPk(input.customer_id, { transaction: t });
  if (!customer) throw AppError.badRequest('customer_id: not found');

  if (input.tank_count) {
    const byTanks = await amountForTanks(customer.id, input.tank_count, vientianeDate(input.paid_at), t);
    if (input.amount != null && input.amount !== byTanks) {
      throw AppError.badRequest(`amount: ${input.tank_count} tanks = ${byTanks} kip at the current price, not ${input.amount}`, { field: 'amount', expected: byTanks });
    }
    input.amount = byTanks;
  }
  if (input.amount == null) throw AppError.badRequest('amount: required (or give tank_count)', { field: 'amount' });

  const account = await MoneyAccount.findByPk(input.money_account_id, { transaction: t });
  if (!account || !account.is_active) throw AppError.badRequest('money_account_id: not found or inactive');
  if ((account.type === 'BANK') !== (input.method === 'TRANSFER')) {
    throw AppError.conflict(`${input.method} cannot go into "${account.name}" (${account.type})`, { code: 'ACCOUNT_METHOD', field: 'money_account_id', name: account.name });
  }

  // Lock the customer's open sales so two payments cannot settle the same bill twice
  const open = await Sale.findAll({
    where: { customer_id: customer.id, status: 'COMPLETED', balance_due: { [Op.gt]: 0 } },
    order: [['sale_date', 'ASC'], ['id', 'ASC']],
    transaction: t,
    lock: t.LOCK.UPDATE,
  });
  const byId = new Map(open.map((s) => [Number(s.id), s]));

  let plan;
  if (input.allocations) {
    const ids = input.allocations.map((a) => a.sale_id);
    if (new Set(ids).size !== ids.length) throw AppError.badRequest('allocations: each sale may appear only once');
    const sum = input.allocations.reduce((s, a) => s + a.amount, 0);
    if (sum !== input.amount) throw AppError.badRequest(`allocations: total ${sum} must equal amount ${input.amount}`);
    plan = input.allocations.map((a) => {
      const sale = byId.get(a.sale_id);
      if (!sale) throw AppError.badRequest(`allocations: sale ${a.sale_id} is not an open bill of this customer`);
      if (a.amount > sale.balance_due) throw AppError.badRequest(`allocations: sale ${sale.sale_no} owes only ${sale.balance_due}`);
      return { sale, amount: a.amount };
    });
  } else {
    const owed = open.reduce((s, x) => s + x.balance_due, 0);
    // Prepayment and credit are not in the business rules yet, so money beyond the bills is refused
    if (input.amount > owed) throw AppError.conflict(`Customer owes ${owed} kip; payment ${input.amount} is more than that`, { code: 'OVERPAYMENT', owed });
    let left = input.amount;
    plan = [];
    for (const sale of open) {
      if (left === 0) break;
      const part = Math.min(left, sale.balance_due);
      plan.push({ sale, amount: part });
      left -= part;
    }
  }

  const paymentNo = await docNo.next('PM', t, input.paid_at);
  const payment = await Payment.create({
    payment_no: paymentNo, paid_at: input.paid_at, customer_id: customer.id, amount: input.amount,
    tank_count: input.tank_count, method: input.method, money_account_id: account.id,
    transfer_ref: input.transfer_ref, note: input.note, status: 'ACTIVE', created_by: ctx.user.id,
  }, { transaction: t });

  for (const { sale, amount } of plan) {
    await PaymentAllocation.create({ payment_id: payment.id, sale_id: sale.id, amount }, { transaction: t });
    const paid = sale.paid_amount + amount;
    await sale.update({ paid_amount: paid, balance_due: sale.grand_total - paid, payment_status: paymentStatus(paid, sale.grand_total) }, { transaction: t });
  }
  await ledger.adjustCustomerBalance(t, customer.id, -input.amount);
  await ledger.moveMoney(t, ctx, { accountId: account.id, amount: input.amount, source: 'PAYMENT', refTable: 'payments', refId: payment.id, note: paymentNo, movedAt: input.paid_at });
  await audit.log(ctx, { action: 'CREATE', table: 'payments', recordId: payment.id, after: { ...payment.get({ plain: true }), allocations: plan.map((p) => ({ sale_id: p.sale.id, amount: p.amount })) } }, t);
  return payment;
}

async function create(body, ctx) {
  const payment = await sequelize.transaction((t) => createInTransaction(t, ctx, body || {}));
  return get(payment.id, ctx.user);
}

async function voidPayment(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const payment = await Payment.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE, include: [{ model: PaymentAllocation, as: 'allocations' }] });
    if (!payment) throw AppError.notFound();
    if (payment.status === 'VOID') throw AppError.conflict('Payment is already void', { code: 'ALREADY_VOID' });
    const before = payment.get({ plain: true });

    for (const alloc of payment.allocations) {
      const sale = await Sale.findByPk(alloc.sale_id, { transaction: t, lock: t.LOCK.UPDATE });
      const paid = sale.paid_amount - alloc.amount;
      await sale.update({ paid_amount: paid, balance_due: sale.grand_total - paid, payment_status: paymentStatus(paid, sale.grand_total) }, { transaction: t });
    }
    await ledger.adjustCustomerBalance(t, payment.customer_id, payment.amount);
    // Fails with INSUFFICIENT_FUNDS if the holder already passed the money on; move it back first
    await ledger.moveMoney(t, ctx, { accountId: payment.money_account_id, amount: -payment.amount, source: 'PAYMENT', refTable: 'payments', refId: payment.id, note: `void ${payment.payment_no}` });
    await payment.update({ status: 'VOID', void_reason: reason, voided_at: new Date(), voided_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'payments', recordId: payment.id, before, after: payment }, t);
  });
  return get(id, ctx.user);
}

// Read only: how many water tanks each payment paid for, from the bills it was allocated to.
// A bill's tanks are the charged tanks of its water lines (FILL, WATER); free and bonus tanks are not paid for.
// A part payment pays that share of them: tanks x allocated / bill total, kept x100 as a whole number
// (300 = 3 tanks, 233 = about 2.3). An opening-balance bill has no lines, so no tanks.
async function billTanks(paymentIds) {
  const out = new Map();
  if (!paymentIds.length) return out;
  const rows = await sequelize.query(
    `SELECT pa.payment_id, pa.sale_id, pa.amount, s.grand_total, COALESCE(w.qty, 0) AS qty
       FROM payment_allocations pa
       JOIN sales s ON s.id = pa.sale_id
       LEFT JOIN (SELECT si.sale_id, SUM(si.qty_charged) AS qty FROM sale_items si
                    JOIN products p ON p.id = si.product_id AND p.kind IN ('FILL', 'WATER')
                   GROUP BY si.sale_id) w ON w.sale_id = pa.sale_id
      WHERE pa.payment_id IN (:ids)`,
    { replacements: { ids: paymentIds }, type: sequelize.QueryTypes.SELECT },
  );
  for (const r of rows) {
    const qty = Number(r.qty);
    const total = Number(r.grand_total);
    const amount = Number(r.amount);
    const x100 = qty && total > 0 ? Math.min(qty * 100, Math.round((qty * amount * 100) / total)) : 0;
    const p = out.get(Number(r.payment_id)) || { total: 0, bySale: new Map() };
    p.total += x100;
    p.bySale.set(Number(r.sale_id), x100);
    out.set(Number(r.payment_id), p);
  }
  return out;
}

async function get(id, user) {
  const payment = await Payment.findOne({
    where: { id: v.id(id, 'id'), ...ownScope(user) },
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'code', 'name'] },
      { model: MoneyAccount, as: 'account', attributes: ['id', 'name', 'type'] },
      { model: PaymentAllocation, as: 'allocations', include: [{ model: Sale, as: 'sale', attributes: ['id', 'sale_no', 'sale_date', 'grand_total', 'balance_due'] }] },
    ],
    order: [[{ model: PaymentAllocation, as: 'allocations' }, 'id', 'ASC']],
  });
  if (!payment) throw AppError.notFound();
  const tanks = (await billTanks([payment.id])).get(payment.id);
  const json = payment.toJSON();
  json.bill_tanks_x100 = tanks ? tanks.total : 0;
  for (const a of json.allocations) a.tanks_x100 = tanks?.bySale.get(Number(a.sale_id)) ?? 0;
  return json;
}

async function list(query, user, { limit, offset }) {
  const where = { ...ownScope(user) };
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) {
    where.paid_at = { ...(from && { [Op.gte]: `${from} 00:00:00` }), ...(to && { [Op.lte]: `${to} 23:59:59` }) };
  }
  if (query.customer_id) where.customer_id = v.id(query.customer_id, 'customer_id');
  if (query.method) where.method = v.oneOf(query.method, 'method', ['CASH', 'TRANSFER']);
  if (query.money_account_id) where.money_account_id = v.id(query.money_account_id, 'money_account_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  const res = await Payment.findAndCountAll({
    where,
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'code', 'name'] },
      { model: MoneyAccount, as: 'account', attributes: ['id', 'name', 'type'] },
    ],
    order: [['paid_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
  const tanks = await billTanks(res.rows.map((r) => r.id));
  return { count: res.count, rows: res.rows.map((r) => ({ ...r.toJSON(), bill_tanks_x100: tanks.get(r.id)?.total ?? 0 })) };
}

module.exports = { create, createInTransaction, voidPayment, get, list };
