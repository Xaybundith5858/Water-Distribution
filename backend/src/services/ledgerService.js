// Every change to money, stock or a customer's balance goes through here, so the cached
// balance and the ledger row are always written together under a row lock.
const { MoneyAccount, MoneyMovement, Product, StockMovement, Customer } = require('../models');
const AppError = require('../utils/AppError');

async function moveMoney(t, ctx, { accountId, amount, source, refTable, refId, note, movedAt = new Date() }) {
  if (!Number.isSafeInteger(amount) || amount === 0) throw new Error('moveMoney needs a non-zero integer amount');
  const account = await MoneyAccount.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!account) throw AppError.badRequest('money_account_id: not found');
  if (!account.is_active) throw AppError.badRequest(`money account "${account.name}" is inactive`);
  const next = account.balance + amount;
  // Holders cannot hand out money they do not have; enter the opening balance first
  if (next < 0) {
    throw AppError.conflict(`Not enough money in "${account.name}"`, { code: 'INSUFFICIENT_FUNDS', balance: account.balance, needed: -amount });
  }
  await account.update({ balance: next }, { transaction: t });
  await MoneyMovement.create({
    moved_at: movedAt, money_account_id: accountId, amount, source,
    ref_table: refTable, ref_id: refId, note, created_by: ctx.user.id,
  }, { transaction: t });
  return account;
}

async function moveStock(t, ctx, { productId, qty, type, refTable, refId, note, movedAt = new Date() }) {
  if (!Number.isSafeInteger(qty) || qty === 0) throw new Error('moveStock needs a non-zero integer qty');
  const product = await Product.findByPk(productId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!product) throw AppError.badRequest('product not found');
  if (!product.track_stock) return product;
  const next = product.stock_qty + qty;
  if (next < 0) {
    throw AppError.conflict(`Not enough stock of "${product.name}"`, { code: 'INSUFFICIENT_STOCK', stock: product.stock_qty, needed: -qty });
  }
  await product.update({ stock_qty: next }, { transaction: t });
  await StockMovement.create({
    moved_at: movedAt, product_id: productId, type, qty,
    ref_table: refTable, ref_id: refId, note, created_by: ctx.user.id,
  }, { transaction: t });
  return product;
}

async function adjustCustomerBalance(t, customerId, delta) {
  if (delta === 0) return;
  const customer = await Customer.findByPk(customerId, { transaction: t, lock: t.LOCK.UPDATE });
  await customer.update({ balance_due: customer.balance_due + delta }, { transaction: t });
}

module.exports = { moveMoney, moveStock, adjustCustomerBalance };
