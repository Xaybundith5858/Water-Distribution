// Stock on hand for tracked products (caps, materials, empty tanks), stock counts, and purchases.
// A purchase adds stock and creates one expense paid from the buyer's money account, in the same transaction;
// voiding it takes the stock back out and voids that expense (money returns to the account).
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');

const { sequelize, Product, StockMovement, Purchase, PurchaseItem, Supplier, MoneyAccount, Expense, ExpenseCategory } = m;
const tankStock = require('./tankStockService');

const todayVientiane = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());
const noon = (date) => new Date(`${date}T12:00:00+07:00`);

async function overview() {
  const products = await Product.findAll({
    where: { track_stock: true, is_active: true },
    attributes: ['id', 'code', 'name', 'unit', 'kind', 'stock_qty', 'min_stock'],
    order: [['kind', 'ASC'], ['code', 'ASC']],
  });
  const rows = products.map((p) => ({ ...p.get({ plain: true }), low: p.min_stock > 0 && p.stock_qty <= p.min_stock }));
  return { data: rows, low_count: rows.filter((r) => r.low).length };
}

const TYPES = ['OPENING', 'PURCHASE', 'SALE', 'PRODUCE_USE', 'ADJUST', 'DAMAGE', 'VOID'];

async function movements(query, { limit, offset }) {
  const where = {};
  if (query.product_id) where.product_id = v.id(query.product_id, 'product_id');
  if (query.type) where.type = v.oneOf(query.type, 'type', TYPES);
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  // moved_at is stored in Vientiane time (the connection's timezone), so plain day bounds are right
  if (from || to) where.moved_at = { ...(from && { [Op.gte]: `${from} 00:00:00` }), ...(to && { [Op.lte]: `${to} 23:59:59` }) };
  return StockMovement.findAndCountAll({
    where,
    include: [{ model: Product, as: 'product', attributes: ['id', 'code', 'name', 'unit'] }],
    order: [['moved_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
}

// OPENING: the first count at go-live, once per product. COUNT: enter what is on the shelf, the
// difference becomes an ADJUST. DAMAGE: broken or lost items taken out, with a reason.
async function adjust(body, ctx) {
  const b = body || {};
  const mode = v.oneOf(b.mode, 'mode', ['OPENING', 'COUNT', 'DAMAGE']);
  const productId = v.id(b.product_id, 'product_id');
  const qty = v.int(b.qty, 'qty', { min: mode === 'DAMAGE' ? 1 : 0, max: 10000000 });
  const date = v.date(b.date, 'date', { optional: true }) || todayVientiane();
  if (date > todayVientiane()) throw AppError.badRequest('date: cannot be in the future', { code: 'FUTURE_DATE', field: 'date' });
  const note = v.str(b.note, 'note', { optional: mode !== 'DAMAGE', max: 255 });

  return sequelize.transaction(async (t) => {
    const product = await Product.findByPk(productId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!product || !product.is_active) throw AppError.badRequest('product_id: not found or inactive', { field: 'product_id' });
    if (!product.track_stock) throw AppError.badRequest('product_id: this product is not stock-tracked', { field: 'product_id' });

    let delta;
    let type;
    if (mode === 'OPENING') {
      const used = await StockMovement.count({ where: { product_id: product.id }, transaction: t });
      if (used) throw AppError.conflict('This product already has stock movements; use a count instead', { code: 'STOCK_OPENING_EXISTS' });
      if (qty === 0) throw AppError.badRequest('qty: opening stock must be more than 0', { field: 'qty' });
      [delta, type] = [qty, 'OPENING'];
    } else if (mode === 'COUNT') {
      [delta, type] = [qty - product.stock_qty, 'ADJUST'];
      if (delta === 0) return { product_id: product.id, stock_qty: product.stock_qty, delta: 0 };
    } else {
      [delta, type] = [-qty, 'DAMAGE'];
    }
    // Fewer plant tanks owned: they come out of the empties at the plant (broken full ones: count the full tanks again first)
    if (product.kind === 'TANK' && delta < 0) await tankStock.needEmpties(t, -delta, 'taking tanks out');
    const moveNote = (mode === 'COUNT' ? `count ${qty}${note ? ` · ${note}` : ''}` : note) || null;
    const updated = await ledger.moveStock(t, ctx, { productId: product.id, qty: delta, type, refTable: null, refId: null, note: moveNote, movedAt: noon(date) });
    await audit.log(ctx, { action: type, table: 'products', recordId: product.id, before: { stock_qty: updated.stock_qty - delta }, after: { stock_qty: updated.stock_qty, delta, note: moveNote } }, t);
    return { product_id: product.id, stock_qty: updated.stock_qty, delta };
  });
}

const purchaseInclude = [
  { model: Supplier, as: 'supplier', attributes: ['id', 'name'] },
  { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] },
  { model: PurchaseItem, as: 'items', include: [{ model: Product, as: 'product', attributes: ['id', 'code', 'name', 'unit'] }] },
];

async function getPurchase(id) {
  const p = await Purchase.findByPk(v.id(id, 'id'), { include: purchaseInclude, order: [[{ model: PurchaseItem, as: 'items' }, 'id', 'ASC']] });
  if (!p) throw AppError.notFound();
  const expense = await Expense.findOne({ where: { purchase_id: p.id }, attributes: ['id', 'expense_no', 'status', 'category_id'] });
  return { ...p.get({ plain: true }), expense };
}

async function listPurchases(query, { limit, offset }) {
  const where = {};
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.purchased_at = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  if (query.supplier_id) where.supplier_id = v.id(query.supplier_id, 'supplier_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  return Purchase.findAndCountAll({
    where,
    include: [{ model: Supplier, as: 'supplier', attributes: ['id', 'name'] }, { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }],
    order: [['purchased_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
    distinct: true,
  });
}

function purchaseInput(b) {
  const input = {
    purchased_at: v.date(b.purchased_at, 'purchased_at', { notFuture: true }),
    supplier_id: v.id(b.supplier_id, 'supplier_id', { optional: true }),
    money_account_id: v.id(b.money_account_id, 'money_account_id'),
    category_id: v.id(b.category_id, 'category_id'),
    currency: v.oneOf(b.currency, 'currency', ['LAK', 'THB', 'USD'], { optional: true }) || 'LAK',
    foreign_amount: v.decimal(b.foreign_amount, 'foreign_amount', { optional: true }),
    note: v.str(b.note, 'note', { optional: true, max: 255 }),
    items: v.arr(b.items, 'items', { min: 1, max: 50 }).map((it, i) => ({
      product_id: v.id(it?.product_id, `items[${i}].product_id`),
      qty: v.int(it?.qty, `items[${i}].qty`, { min: 1, max: 10000000 }),
      unit_cost: v.lak(it?.unit_cost, `items[${i}].unit_cost`, { max: 1000000000 }),
    })),
  };
  if (input.purchased_at > todayVientiane()) throw AppError.badRequest('purchased_at: cannot be in the future', { code: 'FUTURE_DATE', field: 'purchased_at' });
  if (new Set(input.items.map((it) => it.product_id)).size !== input.items.length) throw AppError.badRequest('items: each product once');
  if (input.currency !== 'LAK' && !input.foreign_amount) throw AppError.badRequest('foreign_amount: required when paid in THB or USD', { field: 'foreign_amount' });
  if (input.currency === 'LAK') input.foreign_amount = null;
  input.items.forEach((it) => { it.line_total = it.qty * it.unit_cost; });
  input.total = input.items.reduce((s, it) => s + it.line_total, 0);
  if (!Number.isSafeInteger(input.total)) throw AppError.badRequest('items: total too large');
  if (input.total < 1) throw AppError.badRequest('items: total must be more than 0', { field: 'items' });
  return input;
}

async function createPurchase(body, ctx) {
  const input = purchaseInput(body || {});
  const id = await sequelize.transaction(async (t) => {
    const account = await MoneyAccount.findByPk(input.money_account_id, { transaction: t });
    if (!account || !account.is_active) throw AppError.badRequest('money_account_id: not found or inactive', { field: 'money_account_id' });
    const cat = await ExpenseCategory.findByPk(input.category_id, { transaction: t });
    if (!cat || !cat.is_active) throw AppError.badRequest('category_id: not found or inactive', { field: 'category_id' });
    if (input.supplier_id) {
      const sup = await Supplier.findByPk(input.supplier_id, { transaction: t });
      if (!sup || !sup.is_active) throw AppError.badRequest('supplier_id: not found or inactive', { field: 'supplier_id' });
    }
    const products = await Product.findAll({ where: { id: input.items.map((it) => it.product_id) }, transaction: t });
    for (const it of input.items) {
      const p = products.find((x) => x.id === it.product_id);
      if (!p || !p.is_active) throw AppError.badRequest(`items: product ${it.product_id} not found or inactive`);
      it.product = p;
    }

    const no = await docNo.next('PR', t, noon(input.purchased_at));
    const purchase = await Purchase.create({
      purchase_no: no, purchased_at: input.purchased_at, supplier_id: input.supplier_id, total: input.total,
      currency: input.currency, foreign_amount: input.foreign_amount, money_account_id: input.money_account_id,
      status: 'ACTIVE', note: input.note, created_by: ctx.user.id,
    }, { transaction: t });
    for (const it of input.items) {
      await PurchaseItem.create({ purchase_id: purchase.id, product_id: it.product_id, qty: it.qty, unit_cost: it.unit_cost, line_total: it.line_total }, { transaction: t });
      await ledger.moveStock(t, ctx, { productId: it.product_id, qty: it.qty, type: 'PURCHASE', refTable: 'purchases', refId: purchase.id, note: no, movedAt: noon(input.purchased_at) });
    }

    const description = `${no} ${input.items.map((it) => `${it.product.name} ×${it.qty}`).join(', ')}`.slice(0, 255);
    const expNo = await docNo.next('EX', t, noon(input.purchased_at));
    const exp = await Expense.create({
      expense_no: expNo, expense_date: input.purchased_at, category_id: input.category_id, amount: input.total,
      currency: input.currency, foreign_amount: input.foreign_amount, money_account_id: input.money_account_id,
      purchase_id: purchase.id, description, status: 'ACTIVE', created_by: ctx.user.id,
    }, { transaction: t });
    await ledger.moveMoney(t, ctx, { accountId: input.money_account_id, amount: -input.total, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: description, movedAt: v.momentOf(input.purchased_at) });
    await audit.log(ctx, { action: 'CREATE', table: 'purchases', recordId: purchase.id, after: { ...purchase.get({ plain: true }), items: input.items.map(({ product, ...it }) => it), expense_id: exp.id } }, t);
    return purchase.id;
  });
  return getPurchase(id);
}

async function voidPurchase(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const purchase = await Purchase.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!purchase) throw AppError.notFound();
    if (purchase.status === 'VOID') throw AppError.conflict('Purchase is already void', { code: 'ALREADY_VOID' });
    const items = await PurchaseItem.findAll({ where: { purchase_id: purchase.id }, include: [{ model: Product, as: 'product', attributes: ['kind'] }], transaction: t });
    const tanksBack = items.filter((it) => it.product?.kind === 'TANK').reduce((s, it) => s + it.qty, 0);
    await tankStock.needEmpties(t, tanksBack, 'voiding the tanks bought');
    // Stock already used (caps on washing, tanks sold) cannot be taken back: moveStock refuses to go below 0
    for (const it of items) {
      await ledger.moveStock(t, ctx, { productId: it.product_id, qty: -it.qty, type: 'VOID', refTable: 'purchases', refId: purchase.id, note: `void ${purchase.purchase_no}` });
    }
    const exp = await Expense.findOne({ where: { purchase_id: purchase.id }, transaction: t, lock: t.LOCK.UPDATE });
    if (exp && exp.status === 'ACTIVE') {
      await ledger.moveMoney(t, ctx, { accountId: exp.money_account_id, amount: exp.amount, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `void ${exp.expense_no}` });
      await exp.update({ status: 'VOID', void_reason: `void ${purchase.purchase_no}: ${reason}`.slice(0, 255) }, { transaction: t });
    }
    const before = purchase.get({ plain: true });
    await purchase.update({ status: 'VOID', void_reason: reason }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'purchases', recordId: purchase.id, before, after: purchase }, t);
  });
  return getPurchase(id);
}

module.exports = { overview, movements, adjust, listPurchases, getPurchase, createPurchase, voidPurchase };
