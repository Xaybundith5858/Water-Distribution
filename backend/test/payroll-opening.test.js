// Monthly pay with advances, and opening debt (ໜີ້ຍົກມາ) brought in from before the system
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const integrity = require('../src/services/integrityService');

after(() => sequelize.close());

const PERIOD = '2026-03';

describe('payroll', () => {
  let admin;
  let office;
  let acc;
  let washer;
  let clerk;
  const balance = async () => (await models.MoneyAccount.findByPk(acc.id)).balance;
  const rowOf = async (emp) => (await admin.get(`/payroll?period=${PERIOD}`)).body.rows.find((r) => r.employee_id === emp.id);

  before(async () => {
    admin = api(await loginAs());
    office = api(await userWithRole('pr_office', 'OFFICE'));
    acc = (await admin.post('/master/money-accounts', { name: 'ເງິນ (payroll)', type: 'CASH' })).body;
    await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: acc.id, amount: 5000000, note: 'ທົດສອບ' });
    washer = (await admin.post('/master/employees', { nickname: 'ຄົນລ້າງ (payroll)', is_washer: true })).body;
    clerk = (await admin.post('/master/employees', { nickname: 'ພະນັກງານ (payroll)', monthly_salary: 1500000, is_washer: true })).body;
    // 205 tanks for the washer, 100 for the clerk in March
    const res = await admin.post('/production/batches', { batch_date: `${PERIOD}-10`, workers: [{ employee_id: washer.id, qty: 205 }, { employee_id: clerk.id, qty: 100 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  });

  test('only payroll.manage reaches it', async () => {
    assert.equal((await office.get(`/payroll?period=${PERIOD}`)).status, 403);
    assert.equal((await office.post('/payroll/advances', {})).status, 403);
  });

  test('the month lists wash wages, salary and open advances', async () => {
    const adv = await admin.post('/payroll/advances', { employee_id: clerk.id, advanced_at: `${PERIOD}-15`, amount: 500000, money_account_id: acc.id, note: 'ເບີກກ່ອນ' });
    assert.equal(adv.status, 201, JSON.stringify(adv.body));
    assert.equal(await balance(), 4500000);
    // An advance after the month is not counted in it
    await admin.post('/payroll/advances', { employee_id: clerk.id, advanced_at: '2026-04-02', amount: 100000, money_account_id: acc.id });
    const row = await rowOf(clerk);
    assert.deepEqual([row.wash_amount, row.monthly_salary, row.advances, row.net_amount, row.payroll], [100000, 1500000, 500000, 1100000, null]);
    const w = await rowOf(washer);
    assert.deepEqual([w.wash_qty_x100, w.wash_amount, w.net_amount], [20500, 205000, 205000]);
  });

  test('pay: gross booked as WASH + PAYROLL expenses, account loses only the net', async () => {
    const before = await balance();
    const res = await admin.post('/payroll/pay', { employee_id: clerk.id, period: PERIOD, extra_amount: 200000, money_account_id: acc.id, paid_on: '2026-04-01' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    // 100,000 + 1,500,000 + 200,000 - 500,000 = 1,300,000
    assert.deepEqual([res.body.wash_amount, res.body.monthly_salary, res.body.extra_amount, res.body.advance_deducted, res.body.net_amount], [100000, 1500000, 200000, 500000, 1300000]);
    assert.equal(before - (await balance()), 1300000);
    const exps = await models.Expense.findAll({ where: { payroll_id: res.body.id }, include: [{ model: models.ExpenseCategory, as: 'category' }] });
    assert.deepEqual(exps.map((e) => [e.category.code, e.amount, e.expense_date]).sort(), [['PAYROLL', 1700000, '2026-04-01'], ['WASH', 100000, '2026-04-01']]);
    // Twice is refused; the batch month is closed for that person; its expense cannot be voided alone
    assert.equal((await admin.post('/payroll/pay', { employee_id: clerk.id, period: PERIOD, money_account_id: acc.id })).body.error.code, 'PAYROLL_PAID');
    assert.equal((await admin.post('/production/batches', { batch_date: `${PERIOD}-20`, workers: [{ employee_id: clerk.id, qty: 5 }] })).body.error.code, 'PAYROLL_PAID');
    assert.equal((await admin.post(`/expenses/${exps[0].id}/void`, { reason: 'x' })).status, 409);
    const adv = await models.SalaryAdvance.findOne({ where: { employee_id: clerk.id, amount: 500000 } });
    assert.equal(adv.payroll_id, res.body.id);
    assert.equal((await admin.post(`/payroll/advances/${adv.id}/void`, { reason: 'x' })).body.error.code, 'ADVANCE_DEDUCTED');
    const row = await rowOf(clerk);
    assert.equal(row.payroll.id, res.body.id);
    assert.equal(row.net_amount, 1300000);
  });

  test('void puts the money, expenses and advances back', async () => {
    const p = await models.Payroll.findOne({ where: { employee_id: clerk.id, status: 'PAID' } });
    const before = await balance();
    const res = await admin.post(`/payroll/${p.id}/void`, { reason: 'ຜິດ' });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'VOID');
    assert.equal((await balance()) - before, 1300000);
    assert.equal(await models.Expense.count({ where: { payroll_id: p.id, status: 'ACTIVE' } }), 0);
    assert.equal((await models.SalaryAdvance.findOne({ where: { employee_id: clerk.id, amount: 500000 } })).payroll_id, null);
    assert.equal((await rowOf(clerk)).advances, 500000);
  });

  test('advances bigger than the pay are refused; nothing to pay is refused', async () => {
    await admin.post('/payroll/advances', { employee_id: washer.id, advanced_at: `${PERIOD}-20`, amount: 300000, money_account_id: acc.id });
    assert.equal((await admin.post('/payroll/pay', { employee_id: washer.id, period: PERIOD, money_account_id: acc.id })).body.error.code, 'ADVANCE_EXCEEDS');
    const nobody = (await admin.post('/master/employees', { nickname: 'ບໍ່ມີວຽກ (payroll)' })).body;
    assert.equal((await admin.post('/payroll/pay', { employee_id: nobody.id, period: PERIOD, money_account_id: acc.id })).status, 400);
    // Void the advance: money back, then the washer is paid in full
    const adv = await models.SalaryAdvance.findOne({ where: { employee_id: washer.id, status: 'ACTIVE' } });
    assert.equal((await admin.post(`/payroll/advances/${adv.id}/void`, { reason: 'ຄືນແລ້ວ' })).status, 200);
    const paid = await admin.post('/payroll/pay', { employee_id: washer.id, period: PERIOD, money_account_id: acc.id });
    assert.equal(paid.body.net_amount, 205000);
    assert.deepEqual(await integrity.run(), {});
  });
});

describe('opening debt', () => {
  let admin;
  let staff;
  let agent;
  let acc;
  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('ob_staff', 'STAFF'));
    agent = (await admin.post('/master/customers', { name: 'ຕົວແທນ ໜີ້ເກົ່າ (opening)', category: 'AGENT', bonus_bp: 1200 })).body;
    acc = (await admin.post('/master/money-accounts', { name: 'ເງິນ (opening)', type: 'CASH' })).body;
  });

  test('owed and paid like a bill, but not revenue', async () => {
    assert.equal((await staff.post('/sales/opening', { customer_id: agent.id, sale_date: '2026-02-28', amount: 700000 })).status, 403);
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { sale_date: '2026-02-30' }]) {
      assert.equal((await admin.post('/sales/opening', { customer_id: agent.id, sale_date: '2026-02-28', amount: 700000, ...bad })).status, 400, JSON.stringify(bad));
    }
    const res = await admin.post('/sales/opening', { customer_id: agent.id, sale_date: '2026-02-28', amount: 700000, note: 'ໜີ້ຍົກມາ' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.match(res.body.sale_no, /^OB-2026-/);
    assert.deepEqual([res.body.total, res.body.opening_amount, res.body.grand_total, res.body.balance_due, res.body.items.length], [0, 700000, 700000, 700000, 0]);
    assert.equal((await models.Customer.findByPk(agent.id)).balance_due, 700000);
    const profit = await admin.get('/reports/profit?date_from=2026-02-01&date_to=2026-02-28');
    assert.equal(profit.status, 200);
    const rev = await sequelize.query("SELECT COALESCE(SUM(total),0) AS r FROM sales WHERE status='COMPLETED' AND sale_date BETWEEN '2026-02-01' AND '2026-02-28'", { type: 'SELECT' });
    assert.equal(profit.body.revenue, Number(rev[0].r));

    // The statement shows it as its own line; the next month opens with it
    const feb = await admin.get(`/reports/agent-statement?customer_id=${agent.id}&period=2026-02`);
    assert.deepEqual(feb.body.lines.map((l) => [l.type, l.debit]), [['OPENING', 700000]]);
    const mar = await admin.get(`/reports/agent-statement?customer_id=${agent.id}&period=2026-03`);
    assert.equal(mar.body.opening, 700000);

    // A payment settles it (FIFO)
    const pay = await admin.post('/payments', { customer_id: agent.id, amount: 300000, paid_at: '2026-03-02T10:00:00+07:00', method: 'CASH', money_account_id: acc.id });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    const sale = await models.Sale.findByPk(res.body.id);
    assert.deepEqual([sale.paid_amount, sale.balance_due, sale.payment_status], [300000, 400000, 'PARTIAL']);
    // Paid bills cannot be voided before their payments
    assert.equal((await admin.post(`/sales/${sale.id}/void`, { reason: 'x' })).body.error.code, 'HAS_PAYMENTS');
  });

  test('a wrong opening debt is voided like a sale', async () => {
    const res = await admin.post('/sales/opening', { customer_id: agent.id, sale_date: '2026-02-28', amount: 50000 });
    const before = (await models.Customer.findByPk(agent.id)).balance_due;
    assert.equal((await admin.post(`/sales/${res.body.id}/void`, { reason: 'ໃສ່ຜິດ' })).status, 200);
    assert.equal(before - (await models.Customer.findByPk(agent.id)).balance_due, 50000);
  });
});
