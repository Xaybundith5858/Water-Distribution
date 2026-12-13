// Monthly pay per person: wash wages of the month (from washing batches) + monthly salary + extra,
// minus advances (ເບີກກ່ອນ) not yet deducted. Paying books the gross as expenses (WASH for wash wages,
// PAYROLL for salary and extra) and gives back the advances already handed out, so the paying account
// loses only the net. Voiding puts everything back.
//
// Money with real numbers: wash 205 tanks = 205,000, salary 1,500,000, extra 0, advance 500,000
//   expenses: WASH 205,000 + PAYROLL 1,500,000 (gross 1,705,000) | account: -1,705,000 + 500,000 = -1,205,000 (net)
// Whole thousands (owner, 2026-12-11, payCarry.js): the net + kip carried from the person's last payment is paid
// rounded down to 1,000, the rest carried on; the WASH expense (or PAYROLL when there are no wash wages) takes the
// difference, so expenses = what left the account + advances.
//   net 1,205,002 + carried 6 -> pays 1,205,000, carries 8; WASH 205,000 + 6 - 8 = 204,998.
const { Op, QueryTypes } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');
const { PAY_UNIT, rounded, carryByEmployee, assertCarryFree } = require('./payCarry');

const { sequelize, Payroll, SalaryAdvance, Employee, Expense, ExpenseCategory, MoneyAccount } = m;

const periodEnd = (period) => {
  const [y, mo] = period.split('-').map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};

// Wash wages of the month per employee (ACTIVE batches only), less what was already paid by a wash payment
async function washFor(period, employeeId, t) {
  const rows = await sequelize.query(
    `SELECT w.employee_id, SUM(w.share_qty_x100) AS qty_x100, SUM(w.wage_amount) AS amount
       FROM production_workers w JOIN production_batches b ON b.id = w.batch_id
      WHERE b.status = 'ACTIVE' AND b.batch_date BETWEEN :start AND LAST_DAY(:start) AND w.wash_payment_id IS NULL
        ${employeeId ? 'AND w.employee_id = :emp' : ''}
      GROUP BY w.employee_id`,
    { replacements: { start: `${period}-01`, emp: employeeId }, type: QueryTypes.SELECT, transaction: t },
  );
  return new Map(rows.map((r) => [r.employee_id, { qty_x100: Number(r.qty_x100), amount: Number(r.amount) }]));
}

// Advances handed out up to the end of the month and not yet deducted
const openAdvances = (employeeId, period, t) => SalaryAdvance.findAll({
  where: { employee_id: employeeId, status: 'ACTIVE', payroll_id: null, advanced_at: { [Op.lte]: periodEnd(period) } },
  order: [['advanced_at', 'ASC'], ['id', 'ASC']],
  transaction: t,
  ...(t && { lock: t.LOCK.UPDATE }),
});

// One row per person who has something this month: wash wages, a salary, open advances or a payslip
async function month(query) {
  const period = v.period(query.period, 'period');
  const wash = await washFor(period);
  const payrolls = await Payroll.findAll({ where: { period, status: 'PAID' }, include: [{ model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }] });
  const advances = await SalaryAdvance.findAll({ where: { status: 'ACTIVE', payroll_id: null, advanced_at: { [Op.lte]: periodEnd(period) } } });
  const employees = await Employee.findAll({ order: [['code', 'ASC']] });
  const carries = await carryByEmployee(employees.map((e) => e.id));
  const rows = [];
  for (const e of employees) {
    const paid = payrolls.find((p) => p.employee_id === e.id) || null;
    const w = wash.get(e.id) || { qty_x100: 0, amount: 0 };
    const adv = advances.filter((a) => a.employee_id === e.id).reduce((s, a) => s + a.amount, 0);
    const salary = paid ? paid.monthly_salary : (e.is_active ? e.monthly_salary : 0);
    if (!paid && !w.amount && !salary && !adv) continue;
    const gross = paid ? paid.wash_amount + paid.monthly_salary + paid.extra_amount : w.amount + salary;
    const net = paid ? paid.net_amount : gross - adv;
    // paid: what the payslip paid; not paid yet: what paying now would pay (extra added in the pay dialog changes it)
    const carryIn = paid ? paid.carry_in : carries.get(e.id) || 0;
    const due = net > 0 ? rounded(net + carryIn) : { pay: 0, carryOut: carryIn };
    const carryOut = paid ? paid.carry_out : due.carryOut;
    rows.push({
      employee_id: e.id, code: e.code, nickname: e.nickname, is_active: e.is_active,
      wash_qty_x100: paid ? paid.wash_qty_x100 : w.qty_x100,
      wash_amount: paid ? paid.wash_amount : w.amount,
      monthly_salary: salary,
      extra_amount: paid ? paid.extra_amount : 0,
      advances: paid ? paid.advance_deducted : adv,
      net_amount: net,
      carry_in: carryIn,
      carry_out: carryOut,
      pay_amount: paid ? net + carryIn - carryOut : due.pay,
      payroll: paid && { id: paid.id, payroll_no: paid.payroll_no, paid_at: paid.paid_at, account: paid.account },
    });
  }
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  return { period, rows, totals: { wash_amount: sum('wash_amount'), monthly_salary: sum('monthly_salary'), extra_amount: sum('extra_amount'), advances: sum('advances'), net_amount: sum('net_amount'), pay_amount: sum('pay_amount') } };
}

async function category(code, t) {
  const cat = await ExpenseCategory.findOne({ where: { code }, transaction: t });
  if (!cat) throw AppError.badRequest(`Expense category ${code} is missing`);
  return cat;
}

async function pay(body, ctx) {
  const b = body || {};
  const employeeId = v.id(b.employee_id, 'employee_id');
  const period = v.period(b.period, 'period');
  const extra = v.lak(b.extra_amount, 'extra_amount', { optional: true }) ?? 0;
  const accountId = v.id(b.money_account_id, 'money_account_id', { optional: true });
  const paidOn = v.date(b.paid_on, 'paid_on', { optional: true, notFuture: true });
  const note = v.str(b.note, 'note', { optional: true });
  const paidAt = paidOn ? new Date(`${paidOn}T12:00:00+07:00`) : new Date();

  const id = await sequelize.transaction(async (t) => {
    // The employee row is the lock: two payslips for one person cannot race
    const emp = await Employee.findByPk(employeeId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!emp) throw AppError.badRequest('employee_id: not found');
    if (await Payroll.count({ where: { employee_id: emp.id, period, status: 'PAID' }, transaction: t })) {
      throw AppError.conflict('This person is already paid for this month', { code: 'PAYROLL_PAID' });
    }
    const wash = (await washFor(period, emp.id, t)).get(emp.id) || { qty_x100: 0, amount: 0 };
    const salary = emp.monthly_salary;
    const advances = await openAdvances(emp.id, period, t);
    const advanceTotal = advances.reduce((s, a) => s + a.amount, 0);
    const gross = wash.amount + salary + extra;
    if (!gross) throw AppError.badRequest('Nothing to pay for this month', { code: 'NOTHING_TO_PAY' });
    if (advanceTotal > gross) throw AppError.conflict('Advances are more than the pay of this month', { code: 'ADVANCE_EXCEEDS', advances: advanceTotal, gross });
    const net = gross - advanceTotal;
    const carryIn = (await carryByEmployee([emp.id], t)).get(emp.id) || 0;
    // with nothing left after advances, the carried kip waits for the next payment
    const { pay: paid, carryOut } = net > 0 ? rounded(net + carryIn) : { pay: 0, carryOut: carryIn };
    if (net > 0 && !paid) throw AppError.conflict(`Under ${PAY_UNIT} kip to pay`, { code: 'UNDER_PAY_UNIT', amount: net + carryIn });
    if (net > 0 && !accountId) throw AppError.badRequest('money_account_id: the pay comes out of an account', { field: 'money_account_id' });
    const account = accountId ?? advances[0]?.money_account_id;

    const no = await docNo.next('PY', t, paidAt);
    const payroll = await Payroll.create({
      payroll_no: no, employee_id: emp.id, period, wash_qty_x100: wash.qty_x100, wash_amount: wash.amount,
      monthly_salary: salary, extra_amount: extra, advance_deducted: advanceTotal, net_amount: net, carry_in: carryIn, carry_out: carryOut,
      status: 'PAID', money_account_id: account, paid_at: paidAt, note, created_by: ctx.user.id,
    }, { transaction: t });
    if (advances.length) {
      await SalaryAdvance.update({ payroll_id: payroll.id }, { where: { id: advances.map((a) => a.id) }, transaction: t });
      // The advances were handed out earlier; they come back against this pay so only the net leaves now
      await ledger.moveMoney(t, ctx, { accountId: account, amount: advanceTotal, source: 'ADVANCE', refTable: 'payrolls', refId: payroll.id, note: `${no} ${emp.nickname}`.slice(0, 255), movedAt: paidAt });
    }
    const day = paidAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });
    // the carried kip (in - out) sits on the wash line, where it comes from; without wash wages on the salary line
    const adjust = carryIn - carryOut;
    const onWash = wash.amount > 0 && wash.amount + adjust > 0;
    const parts = [['WASH', wash.amount + (onWash ? adjust : 0)], ['PAYROLL', salary + extra + (onWash ? 0 : adjust)]].filter(([, amt]) => amt > 0);
    for (const [code, amount] of parts) {
      const cat = await category(code, t);
      const expNo = await docNo.next('EX', t, paidAt);
      const exp = await Expense.create({
        expense_no: expNo, expense_date: day, category_id: cat.id, amount, currency: 'LAK', money_account_id: account,
        employee_id: emp.id, payroll_id: payroll.id, description: `${no} ${emp.nickname} ${period}`.slice(0, 255), status: 'ACTIVE', created_by: ctx.user.id,
      }, { transaction: t });
      await ledger.moveMoney(t, ctx, { accountId: account, amount: -amount, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `${expNo} ${no}`, movedAt: paidAt });
    }
    await audit.log(ctx, { action: 'CREATE', table: 'payrolls', recordId: payroll.id, after: { ...payroll.get({ plain: true }), advances: advances.map((a) => a.id) } }, t);
    return payroll.id;
  });
  return get(id);
}

async function voidPayroll(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const p = await Payroll.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw AppError.notFound();
    if (p.status !== 'PAID') throw AppError.conflict('Payslip is not paid', { code: 'ALREADY_VOID' });
    await assertCarryFree({ table: 'payrolls', id: p.id, employee_id: p.employee_id, carry_out: p.carry_out, createdAt: p.createdAt }, t);
    const before = p.get({ plain: true });
    const expenses = await Expense.findAll({ where: { payroll_id: p.id, status: 'ACTIVE' }, transaction: t, lock: t.LOCK.UPDATE });
    for (const exp of expenses) {
      await ledger.moveMoney(t, ctx, { accountId: exp.money_account_id, amount: exp.amount, source: 'EXPENSE', refTable: 'expenses', refId: exp.id, note: `void ${exp.expense_no}` });
      await exp.update({ status: 'VOID', void_reason: `void ${p.payroll_no}: ${reason}`.slice(0, 255) }, { transaction: t });
    }
    if (p.advance_deducted > 0) {
      await ledger.moveMoney(t, ctx, { accountId: p.money_account_id, amount: -p.advance_deducted, source: 'ADVANCE', refTable: 'payrolls', refId: p.id, note: `void ${p.payroll_no}` });
      await SalaryAdvance.update({ payroll_id: null }, { where: { payroll_id: p.id }, transaction: t });
    }
    await p.update({ status: 'VOID', note: [p.note, `VOID: ${reason}`].filter(Boolean).join(' | ').slice(0, 255) }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'payrolls', recordId: p.id, before, after: { ...p.get({ plain: true }), reason } }, t);
  });
  return get(id);
}

async function get(id) {
  const p = await Payroll.findByPk(v.id(id, 'id'), {
    include: [
      { model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname'] },
      { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] },
      { model: SalaryAdvance, as: 'advances' },
    ],
  });
  if (!p) throw AppError.notFound();
  return p;
}

async function createAdvance(body, ctx) {
  const b = body || {};
  const data = {
    employee_id: v.id(b.employee_id, 'employee_id'),
    advanced_at: v.date(b.advanced_at, 'advanced_at', { notFuture: true }),
    amount: v.lak(b.amount, 'amount', { min: 1 }),
    money_account_id: v.id(b.money_account_id, 'money_account_id'),
    note: v.str(b.note, 'note', { optional: true }),
  };
  const id = await sequelize.transaction(async (t) => {
    const emp = await Employee.findByPk(data.employee_id, { transaction: t });
    if (!emp || !emp.is_active) throw AppError.badRequest('employee_id: not found or inactive');
    const adv = await SalaryAdvance.create({ ...data, status: 'ACTIVE', created_by: ctx.user.id }, { transaction: t });
    await ledger.moveMoney(t, ctx, { accountId: data.money_account_id, amount: -data.amount, source: 'ADVANCE', refTable: 'salary_advances', refId: adv.id, note: `${emp.nickname} ${data.note || ''}`.trim().slice(0, 255), movedAt: new Date(`${data.advanced_at}T12:00:00+07:00`) });
    await audit.log(ctx, { action: 'CREATE', table: 'salary_advances', recordId: adv.id, after: adv }, t);
    return adv.id;
  });
  return SalaryAdvance.findByPk(id);
}

async function voidAdvance(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  await sequelize.transaction(async (t) => {
    const adv = await SalaryAdvance.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!adv) throw AppError.notFound();
    if (adv.status === 'VOID') throw AppError.conflict('Advance is already void', { code: 'ALREADY_VOID' });
    if (adv.payroll_id) throw AppError.conflict('Already deducted from a payslip: void the payslip first', { code: 'ADVANCE_DEDUCTED' });
    const before = adv.get({ plain: true });
    await ledger.moveMoney(t, ctx, { accountId: adv.money_account_id, amount: adv.amount, source: 'ADVANCE', refTable: 'salary_advances', refId: adv.id, note: `void: ${reason}`.slice(0, 255) });
    await adv.update({ status: 'VOID', note: [adv.note, `VOID: ${reason}`].filter(Boolean).join(' | ').slice(0, 255) }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'salary_advances', recordId: adv.id, before, after: adv }, t);
  });
  return SalaryAdvance.findByPk(id);
}

async function listAdvances(query, { limit, offset }) {
  const where = {};
  if (query.employee_id) where.employee_id = v.id(query.employee_id, 'employee_id');
  if (query.status) where.status = v.oneOf(query.status, 'status', ['ACTIVE', 'VOID']);
  if (query.open === 'true') Object.assign(where, { status: 'ACTIVE', payroll_id: null });
  return SalaryAdvance.findAndCountAll({
    where, limit, offset,
    include: [{ model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname'] }, { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }],
    order: [['advanced_at', 'DESC'], ['id', 'DESC']],
  });
}

module.exports = { month, pay, voidPayroll, get, createAdvance, voidAdvance, listAdvances, periodEnd };
