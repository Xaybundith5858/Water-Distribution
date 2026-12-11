// Wash wages paid as you go (owner, 2026-11-10): washers are hired by the tank, not by the month, and get paid
// whenever the owner pays. A payment takes every unpaid wash wage of that person up to a day, books one WASH
// expense and takes the money from the chosen account, all in one transaction. Voiding gives it all back and
// the wages show as unpaid again.
//
// Real numbers: ໜ່ອຍ washed 80 tanks on the 9th and 50 on the 10th at 1,000 = 130,000 unpaid.
//   Pay up to the 10th from ແມ່ຕິມ -> WP-2026-00001 130,000, expense WASH 130,000, account -130,000.
//
// Wages in a month already settled by a monthly payslip are not offered here, and a payslip leaves out the
// wages already paid here (payrollService.washFor), so nothing is paid twice.
//
// Whole thousands (owner, 2026-12-11): a payment pays the wages + what the person's last payment carried, rounded
// down to 1,000 kip; the rest (under 1,000) is carried to the next payment. Nobody loses a kip.
//   ໜ່ອຍ 517,002 unpaid, nothing carried -> pays 517,000, carries 2. Next: 300,000 + 2 -> pays 300,000, carries 2.
const { Op, QueryTypes } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');

const { sequelize, WashPayment, ProductionWorker, Employee, Expense, ExpenseCategory, MoneyAccount } = m;
const PAY_UNIT = 1000;
const vientianeDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(d);
const n = (x) => Number(x || 0);

const UNPAID_WHERE = `b.status = 'ACTIVE' AND w.wash_payment_id IS NULL AND b.batch_date <= :upTo
  AND NOT EXISTS (SELECT 1 FROM payrolls p WHERE p.employee_id = w.employee_id AND p.status = 'PAID'
                  AND p.period = DATE_FORMAT(b.batch_date, '%Y-%m'))`;

// Unpaid wash wages per person up to a day
async function unpaid(query) {
  const upTo = query.up_to ? v.date(query.up_to, 'up_to') : vientianeDay();
  const rows = await sequelize.query(
    `SELECT e.id AS employee_id, e.code, e.nickname, COUNT(*) AS batches, MIN(b.batch_date) AS first_date, MAX(b.batch_date) AS last_date,
            SUM(w.share_qty_x100) AS qty_x100, SUM(w.wage_amount) AS amount
       FROM production_workers w JOIN production_batches b ON b.id = w.batch_id JOIN employees e ON e.id = w.employee_id
      WHERE ${UNPAID_WHERE}
      GROUP BY e.id, e.code, e.nickname HAVING SUM(w.wage_amount) > 0
      ORDER BY e.code`,
    { replacements: { upTo }, type: QueryTypes.SELECT },
  );
  const carries = await carryByEmployee(rows.map((r) => r.employee_id));
  const people = rows.map((r) => {
    const amount = n(r.amount);
    const carry = carries.get(r.employee_id) || 0;
    const { pay, carryOut } = rounded(amount + carry);
    return {
      employee_id: r.employee_id, code: r.code, nickname: r.nickname, batches: n(r.batches),
      first_date: r.first_date, last_date: r.last_date, qty_x100: n(r.qty_x100), amount,
      carry_in: carry, pay_amount: pay, carry_out: carryOut,
    };
  });
  return { up_to: upTo, people, total: people.reduce((s, p) => s + p.amount, 0), pay_total: people.reduce((s, p) => s + p.pay_amount, 0) };
}

// Paid in whole thousands; the rest waits for the next payment
const rounded = (total) => ({ pay: Math.floor(total / PAY_UNIT) * PAY_UNIT, carryOut: total % PAY_UNIT });

// Kip each person has waiting from earlier payments: carried out minus carried in, over payments not voided
async function carryByEmployee(ids, t) {
  if (!ids.length) return new Map();
  const rows = await sequelize.query(
    `SELECT employee_id, SUM(carry_out) - SUM(carry_in) AS carry FROM wash_payments
      WHERE status = 'ACTIVE' AND employee_id IN (:ids) GROUP BY employee_id`,
    { replacements: { ids }, type: QueryTypes.SELECT, transaction: t },
  );
  return new Map(rows.map((r) => [r.employee_id, n(r.carry)]));
}

// One person's unpaid wash records (to see what a payment would cover)
async function unpaidRows(employeeId, upTo, t) {
  return sequelize.query(
    `SELECT w.id, w.batch_id, b.batch_no, b.batch_date, w.share_qty_x100, w.wage_amount
       FROM production_workers w JOIN production_batches b ON b.id = w.batch_id
      WHERE w.employee_id = :emp AND ${UNPAID_WHERE}
      ORDER BY b.batch_date, b.id
      ${t ? 'FOR UPDATE' : ''}`,
    { replacements: { emp: employeeId, upTo }, type: QueryTypes.SELECT, transaction: t },
  );
}

async function pay(body, ctx) {
  const b = body || {};
  const employeeId = v.id(b.employee_id, 'employee_id');
  const accountId = v.id(b.money_account_id, 'money_account_id');
  const paidOn = b.paid_on ? v.date(b.paid_on, 'paid_on') : vientianeDay();
  const upTo = b.up_to ? v.date(b.up_to, 'up_to') : paidOn;
  const note = v.str(b.note, 'note', { optional: true });
  // The amount the screen showed: if more wash was recorded meanwhile, the payment is refused instead of paying more
  const expected = v.lak(b.expected_amount, 'expected_amount', { optional: true });
  const paidAt = new Date(`${paidOn}T12:00:00+07:00`);

  const id = await sequelize.transaction(async (t) => {
    // The employee row is the lock: two payments for one person cannot race
    const emp = await Employee.findByPk(employeeId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!emp) throw AppError.badRequest('employee_id: not found');
    const rows = await unpaidRows(emp.id, upTo, t);
    const amount = rows.reduce((s, r) => s + n(r.wage_amount), 0);
    const qtyX100 = rows.reduce((s, r) => s + n(r.share_qty_x100), 0);
    if (!amount) throw AppError.conflict('Nothing to pay: no unpaid wash wages', { code: 'NOTHING_TO_PAY' });
    const carryIn = (await carryByEmployee([emp.id], t)).get(emp.id) || 0;
    const { pay: paid, carryOut } = rounded(amount + carryIn);
    if (!paid) throw AppError.conflict(`Under ${PAY_UNIT} kip to pay: wait for more wash wages`, { code: 'UNDER_PAY_UNIT', amount: amount + carryIn });
    // expected_amount is what the screen showed as the payment (wages + carry, rounded)
    if (expected != null && expected !== paid) throw AppError.conflict('The unpaid amount changed: look again before paying', { code: 'AMOUNT_CHANGED', amount: paid });
    const account = await MoneyAccount.findByPk(accountId, { transaction: t });
    if (!account || !account.is_active) throw AppError.badRequest('money_account_id: not found or inactive', { field: 'money_account_id' });

    const no = await docNo.next('WP', t, paidAt);
    const payment = await WashPayment.create({
      payment_no: no, employee_id: emp.id, paid_at: paidAt, up_to: upTo, qty_x100: qtyX100, amount, carry_in: carryIn, carry_out: carryOut,
      money_account_id: account.id, status: 'ACTIVE', note, created_by: ctx.user.id,
    }, { transaction: t });
    await ProductionWorker.update({ wash_payment_id: payment.id }, { where: { id: rows.map((r) => r.id) }, transaction: t });
    const cat = await ExpenseCategory.findOne({ where: { code: 'WASH' }, transaction: t });
    if (!cat) throw AppError.badRequest('Expense category WASH is missing');
    const expNo = await docNo.next('EX', t, paidAt);
    const exp = await Expense.create({
      expense_no: expNo, expense_date: paidOn, category_id: cat.id, amount: paid, currency: 'LAK', money_account_id: account.id,
      employee_id: emp.id, wash_payment_id: payment.id, description: `${no} ${emp.nickname} ${rows[0].batch_date}..${rows[rows.length - 1].batch_date}`.slice(0, 255),
      status: 'ACTIVE', created_by: ctx.user.id,
    }, { transaction: t });
    await ledger.moveMoney(t, ctx, { accountId: account.id, amount: -paid, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `${expNo} ${no}`, movedAt: paidAt });
    await audit.log(ctx, { action: 'CREATE', table: 'wash_payments', recordId: payment.id, after: { ...payment.get({ plain: true }), workers: rows.map((r) => r.id) } }, t);
    return payment.id;
  });
  return get(id);
}

async function voidPayment(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const p = await WashPayment.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw AppError.notFound();
    if (p.status === 'VOID') throw AppError.conflict('Wash payment is already void', { code: 'ALREADY_VOID' });
    // Wages of a month settled by a payslip since then could never be paid again: void that payslip first
    const [{ settled }] = await sequelize.query(
      `SELECT COUNT(*) AS settled FROM production_workers w JOIN production_batches b ON b.id = w.batch_id
         JOIN payrolls pr ON pr.employee_id = w.employee_id AND pr.status = 'PAID' AND pr.period = DATE_FORMAT(b.batch_date, '%Y-%m')
        WHERE w.wash_payment_id = :id`,
      { replacements: { id: p.id }, type: QueryTypes.SELECT, transaction: t },
    );
    if (n(settled)) throw AppError.conflict('A monthly payslip covers that month now: void the payslip first', { code: 'PAYROLL_PAID' });
    // Its carried kip went into a later payment: void that one first, or the person would be owed twice
    if (n(p.carry_out)) {
      const later = await WashPayment.findOne({ where: { employee_id: p.employee_id, status: 'ACTIVE', carry_in: { [Op.gt]: 0 }, id: { [Op.gt]: p.id } }, transaction: t });
      if (later) throw AppError.conflict(`Its carried kip is in ${later.payment_no}: void that one first`, { code: 'CARRY_USED', payment_no: later.payment_no });
    }
    const before = p.get({ plain: true });
    const expenses = await Expense.findAll({ where: { wash_payment_id: p.id, status: 'ACTIVE' }, transaction: t, lock: t.LOCK.UPDATE });
    for (const exp of expenses) {
      await ledger.moveMoney(t, ctx, { accountId: exp.money_account_id, amount: exp.amount, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `void ${exp.expense_no}` });
      await exp.update({ status: 'VOID', void_reason: `void ${p.payment_no}: ${reason}`.slice(0, 255) }, { transaction: t });
    }
    await ProductionWorker.update({ wash_payment_id: null }, { where: { wash_payment_id: p.id }, transaction: t });
    await p.update({ status: 'VOID', void_reason: reason, voided_at: new Date(), voided_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'wash_payments', recordId: p.id, before, after: p }, t);
  });
  return get(id);
}

const include = [
  { model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname'] },
  { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] },
];

async function get(id) {
  const p = await WashPayment.findByPk(v.id(id, 'id'), { include });
  if (!p) throw AppError.notFound();
  const rows = await sequelize.query(
    `SELECT b.batch_no, b.batch_date, w.share_qty_x100, w.wage_amount FROM production_workers w JOIN production_batches b ON b.id = w.batch_id
      WHERE w.wash_payment_id = :id ORDER BY b.batch_date, b.id`,
    { replacements: { id: p.id }, type: QueryTypes.SELECT },
  );
  return { ...p.get({ plain: true }), batches: rows.map((r) => ({ ...r, share_qty_x100: n(r.share_qty_x100), wage_amount: n(r.wage_amount) })) };
}

async function list(query, { limit, offset }) {
  const where = {};
  const from = v.date(query.date_from, 'date_from', { optional: true });
  const to = v.date(query.date_to, 'date_to', { optional: true });
  if (from || to) {
    where.paid_at = { ...(from && { [Op.gte]: `${from} 00:00:00` }), ...(to && { [Op.lte]: `${to} 23:59:59` }) };
  }
  if (query.employee_id) where.employee_id = v.id(query.employee_id, 'employee_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  return WashPayment.findAndCountAll({ where, include, order: [['paid_at', 'DESC'], ['id', 'DESC']], limit, offset });
}

module.exports = { unpaid, pay, voidPayment, get, list };
