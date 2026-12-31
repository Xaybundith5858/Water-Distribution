// Money held per person or bank account: opening balances, adjustments, hand-overs between
// holders, cash counts, and expenses paid out of an account.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');

const { sequelize, MoneyAccount, MoneyMovement, MoneyTransfer, CashCount, Expense, ExpenseCategory } = m;

async function activeAccount(id, field, t) {
  const account = await MoneyAccount.findByPk(id, { transaction: t });
  if (!account || !account.is_active) throw AppError.badRequest(`${field}: not found or inactive`);
  return account;
}

// OPENING once per account at go-live; ADJUST for a counted difference the owner accepts
async function adjust(body, ctx) {
  const b = body || {};
  const source = v.oneOf(b.source, 'source', ['OPENING', 'ADJUST']);
  const accountId = v.id(b.money_account_id, 'money_account_id');
  const amount = v.int(b.amount, 'amount');
  if (amount === 0) throw AppError.badRequest('amount: must not be 0', { field: 'amount' });
  const note = v.str(b.note, 'note');
  return sequelize.transaction(async (t) => {
    await activeAccount(accountId, 'money_account_id', t);
    if (source === 'OPENING') {
      if (amount < 0) throw AppError.badRequest('amount: an opening balance cannot be negative');
      const prior = await MoneyMovement.count({ where: { money_account_id: accountId }, transaction: t });
      if (prior) throw AppError.conflict('This account already has movements; use ADJUST instead', { code: 'OPENING_EXISTS' });
    }
    const account = await ledger.moveMoney(t, ctx, { accountId, amount, source, note });
    await audit.log(ctx, { action: source, table: 'money_accounts', recordId: accountId, after: { amount, balance: account.balance, note } }, t);
    return { money_account_id: accountId, balance: account.balance };
  });
}

async function createTransfer(body, ctx) {
  const b = body || {};
  const from = v.id(b.from_account_id, 'from_account_id');
  const to = v.id(b.to_account_id, 'to_account_id');
  if (from === to) throw AppError.badRequest('to_account_id: must differ from from_account_id');
  const amount = v.lak(b.amount, 'amount', { min: 1 });
  const at = v.datetime(b.transferred_at, 'transferred_at', { optional: true, notFuture: true }) || new Date();
  const note = v.str(b.note, 'note', { optional: true });
  const id = await sequelize.transaction(async (t) => {
    await activeAccount(from, 'from_account_id', t);
    await activeAccount(to, 'to_account_id', t);
    const no = await docNo.next('MT', t, at);
    const tr = await MoneyTransfer.create({ transfer_no: no, transferred_at: at, from_account_id: from, to_account_id: to, amount, status: 'ACTIVE', note, created_by: ctx.user.id }, { transaction: t });
    // Lock in id order so two opposite transfers cannot deadlock
    const legs = [{ accountId: from, amount: -amount }, { accountId: to, amount }].sort((a, c) => a.accountId - c.accountId);
    for (const leg of legs) {
      await ledger.moveMoney(t, ctx, { ...leg, source: 'TRANSFER', refTable: 'money_transfers', refId: tr.id, note: no, movedAt: at });
    }
    await audit.log(ctx, { action: 'CREATE', table: 'money_transfers', recordId: tr.id, after: tr }, t);
    return tr.id;
  });
  return getTransfer(id);
}

async function voidTransfer(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const tr = await MoneyTransfer.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!tr) throw AppError.notFound();
    if (tr.status === 'VOID') throw AppError.conflict('Transfer is already void', { code: 'ALREADY_VOID' });
    const before = tr.get({ plain: true });
    const legs = [{ accountId: tr.from_account_id, amount: tr.amount }, { accountId: tr.to_account_id, amount: -tr.amount }].sort((a, c) => a.accountId - c.accountId);
    for (const leg of legs) {
      await ledger.moveMoney(t, ctx, { ...leg, source: 'TRANSFER', refTable: 'money_transfers', refId: tr.id, note: `void ${tr.transfer_no}: ${reason}` });
    }
    await tr.update({ status: 'VOID', note: [tr.note, `VOID: ${reason}`].filter(Boolean).join(' | ').slice(0, 255) }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'money_transfers', recordId: tr.id, before, after: { ...tr.get({ plain: true }), reason } }, t);
  });
  return getTransfer(id);
}

async function getTransfer(id) {
  const tr = await MoneyTransfer.findByPk(v.id(id, 'id'), {
    include: [{ model: MoneyAccount, as: 'fromAccount', attributes: ['id', 'name', 'type'] }, { model: MoneyAccount, as: 'toAccount', attributes: ['id', 'name', 'type'] }],
  });
  if (!tr) throw AppError.notFound();
  return tr;
}

async function listTransfers(query, { limit, offset }) {
  const where = {};
  if (query.account_id) {
    const acc = v.id(query.account_id, 'account_id');
    where[Op.or] = [{ from_account_id: acc }, { to_account_id: acc }];
  }
  return MoneyTransfer.findAndCountAll({
    where,
    include: [{ model: MoneyAccount, as: 'fromAccount', attributes: ['id', 'name'] }, { model: MoneyAccount, as: 'toAccount', attributes: ['id', 'name'] }],
    order: [['transferred_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
}

// Counting cash records the gap; it does not change the balance (the owner decides with ADJUST)
async function createCashCount(body, ctx) {
  const b = body || {};
  const accountId = v.id(b.money_account_id, 'money_account_id');
  const counted = v.lak(b.counted_amount, 'counted_amount');
  const note = v.str(b.note, 'note', { optional: true });
  return sequelize.transaction(async (t) => {
    const account = await MoneyAccount.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!account || !account.is_active) throw AppError.badRequest('money_account_id: not found or inactive');
    if (account.type !== 'CASH') throw AppError.badRequest('money_account_id: only cash is counted');
    const row = await CashCount.create({
      money_account_id: accountId, counted_at: new Date(), system_balance: account.balance,
      counted_amount: counted, diff: counted - account.balance, note, counted_by: ctx.user.id,
    }, { transaction: t });
    await audit.log(ctx, { action: 'CREATE', table: 'cash_counts', recordId: row.id, after: row }, t);
    return row;
  });
}

async function listCashCounts(query, { limit, offset }) {
  const where = {};
  if (query.money_account_id) where.money_account_id = v.id(query.money_account_id, 'money_account_id');
  return CashCount.findAndCountAll({
    where,
    include: [{ model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }],
    order: [['counted_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
}

async function listMovements(accountId, query, { limit, offset }) {
  const where = { money_account_id: v.id(accountId, 'id') };
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.moved_at = { ...(from && { [Op.gte]: `${from} 00:00:00` }), ...(to && { [Op.lte]: `${to} 23:59:59` }) };
  if (query.source) where.source = v.oneOf(query.source, 'source', ['PAYMENT', 'EXPENSE', 'TRANSFER', 'ADVANCE', 'PAYROLL', 'DEBT', 'OPENING', 'ADJUST']);
  const result = await MoneyMovement.findAndCountAll({ where, order: [['moved_at', 'DESC'], ['id', 'DESC']], limit, offset });
  // balance_after: the account's balance right after each entry = running sum of every entry of the account
  // up to it, in the list's own order (the cached balance equals this sum: integrity check money_balance).
  // Read-only; worked out over the whole account, so date or source filters do not change it.
  if (result.rows.length) {
    const ids = result.rows.map((r) => r.id);
    const sums = await sequelize.query(
      `SELECT id, balance_after FROM (
         SELECT id, SUM(amount) OVER (ORDER BY moved_at, id ROWS UNBOUNDED PRECEDING) AS balance_after
           FROM money_movements WHERE money_account_id = :acc
       ) x WHERE id IN (:ids)`,
      { replacements: { acc: where.money_account_id, ids }, type: sequelize.QueryTypes.SELECT },
    );
    const byId = new Map(sums.map((r) => [r.id, Number(r.balance_after)]));
    result.rows = result.rows.map((r) => ({ ...r.toJSON(), balance_after: byId.get(r.id) }));
  }
  return result;
}

// Balance per holder, for the "who holds how much" screen
async function summary() {
  const accounts = await MoneyAccount.findAll({
    where: { is_active: true },
    include: [{ model: m.Employee, as: 'holder', attributes: ['id', 'nickname'] }],
    order: [['type', 'ASC'], ['name', 'ASC']],
  });
  const total = (type) => accounts.filter((a) => !type || a.type === type).reduce((s, a) => s + a.balance, 0);
  return { accounts, totals: { cash: total('CASH'), bank: total('BANK'), all: total() } };
}

async function createExpense(body, ctx) {
  const b = body || {};
  const data = {
    expense_date: v.date(b.expense_date, 'expense_date', { notFuture: true }),
    category_id: v.id(b.category_id, 'category_id'),
    amount: v.lak(b.amount, 'amount', { min: 1 }),
    currency: v.oneOf(b.currency, 'currency', ['LAK', 'THB', 'USD'], { optional: true }) || 'LAK',
    foreign_amount: v.decimal(b.foreign_amount, 'foreign_amount', { optional: true }),
    money_account_id: v.id(b.money_account_id, 'money_account_id'),
    vehicle_id: v.id(b.vehicle_id, 'vehicle_id', { optional: true }),
    employee_id: v.id(b.employee_id, 'employee_id', { optional: true }),
    description: v.str(b.description, 'description'),
  };
  if (data.currency !== 'LAK' && !data.foreign_amount) throw AppError.badRequest('foreign_amount: required when paid in THB or USD', { field: 'foreign_amount' });
  if (data.currency === 'LAK') data.foreign_amount = null;

  const id = await sequelize.transaction(async (t) => {
    const cat = await ExpenseCategory.findByPk(data.category_id, { transaction: t });
    if (!cat || !cat.is_active) throw AppError.badRequest('category_id: not found or inactive');
    const no = await docNo.next('EX', t, new Date(`${data.expense_date}T12:00:00+07:00`));
    const exp = await Expense.create({ ...data, expense_no: no, status: 'ACTIVE', created_by: ctx.user.id }, { transaction: t });
    await ledger.moveMoney(t, ctx, { accountId: data.money_account_id, amount: -data.amount, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `${no} ${data.description}`.slice(0, 255), movedAt: v.momentOf(data.expense_date) });
    await audit.log(ctx, { action: 'CREATE', table: 'expenses', recordId: exp.id, after: exp }, t);
    return exp.id;
  });
  return getExpense(id);
}

async function voidExpense(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const exp = await Expense.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!exp) throw AppError.notFound();
    if (exp.status === 'VOID') throw AppError.conflict('Expense is already void', { code: 'ALREADY_VOID' });
    if (exp.payroll_id || exp.wash_payment_id || exp.purchase_id || exp.debt_transaction_id) throw AppError.conflict('Void the payroll, wash payment, purchase or debt payment this expense came from', { code: 'VOID_AT_SOURCE' });
    const before = exp.get({ plain: true });
    await ledger.moveMoney(t, ctx, { accountId: exp.money_account_id, amount: exp.amount, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `void ${exp.expense_no}` });
    await exp.update({ status: 'VOID', void_reason: reason }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'expenses', recordId: exp.id, before, after: exp }, t);
  });
  return getExpense(id);
}

async function getExpense(id) {
  const exp = await Expense.findByPk(v.id(id, 'id'), {
    include: [{ model: ExpenseCategory, as: 'category', attributes: ['id', 'code', 'name'] }, { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }],
  });
  if (!exp) throw AppError.notFound();
  return exp;
}

async function listExpenses(query, { limit, offset }) {
  const where = {};
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) where.expense_date = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  if (query.category_id) where.category_id = v.id(query.category_id, 'category_id');
  if (query.money_account_id) where.money_account_id = v.id(query.money_account_id, 'money_account_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  return Expense.findAndCountAll({
    where,
    include: [{ model: ExpenseCategory, as: 'category', attributes: ['id', 'code', 'name'] }, { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }],
    order: [['expense_date', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
}

module.exports = {
  adjust, createTransfer, voidTransfer, getTransfer, listTransfers, createCashCount, listCashCounts,
  listMovements, summary, createExpense, voidExpense, getExpense, listExpenses,
};
