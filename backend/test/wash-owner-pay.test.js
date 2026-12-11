// Wash records by tank owner (agents' logos / plant tanks) and wash wages paid whenever the owner pays
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

const D1 = '2027-02-09';
const D2 = '2027-02-10';

describe('wash by owner and wash pay', () => {
  let admin;
  let office;
  let agentA;
  let agentB;
  let retail;
  let fill;
  let noy;
  let mon;
  let acc;
  const cust = async (c) => models.Customer.findByPk(c.id);
  const balance = async () => (await models.MoneyAccount.findByPk(acc.id)).balance;
  const full = async () => (await admin.get('/tank-stock')).body.full.qty;

  before(async () => {
    admin = api(await loginAs());
    office = api(await userWithRole('wp_office', 'OFFICE'));
    fill = (await admin.get('/master/products?limit=100')).body.data.find((p) => p.code === 'FILL20');
    agentA = (await admin.post('/master/customers', { name: 'ສາຂາ A (wp)', category: 'AGENT', bonus_bp: 0 })).body;
    agentB = (await admin.post('/master/customers', { name: 'ສາຂາ B (wp)', category: 'AGENT', bonus_bp: 0 })).body;
    retail = (await admin.post('/master/customers', { name: 'ລູກຄ້າ (wp)', category: 'RETAIL' })).body;
    for (const c of [agentA, agentB]) await admin.post(`/customers/${c.id}/prices`, { product_id: fill.id, price: 4000, effective_from: '2027-01-01' });
    noy = (await admin.post('/master/employees', { nickname: 'ໜ່ອຍ (wp)', is_washer: true })).body;
    mon = (await admin.post('/master/employees', { nickname: 'ມອນ (wp)', is_washer: true })).body;
    acc = (await admin.post('/master/money-accounts', { name: 'ເງິນ (wp)', type: 'CASH' })).body;
    await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: acc.id, amount: 1000000, note: 'ທົດສອບ' });
    await admin.post('/tank-intakes', { intake_date: D1, customer_id: agentA.id, qty: 100 });
    await admin.post('/tank-intakes', { intake_date: D1, customer_id: agentB.id, qty: 100 });
  });

  test('per person and owner: A 60 + plant 20 by ໜ່ອຍ, B 40 + plant 10 by ມອນ', async () => {
    const fullBefore = await full();
    const res = await admin.post('/production/batches', {
      batch_date: D1,
      lines: [
        { employee_id: noy.id, customer_id: agentA.id, qty: 60 },
        { employee_id: noy.id, customer_id: null, qty: 20 },
        { employee_id: mon.id, customer_id: agentB.id, qty: 40 },
        { employee_id: mon.id, customer_id: null, qty: 10 },
      ],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.qty_washed, 130);
    assert.equal(res.body.plant_qty, 30);
    assert.equal(res.body.lines.length, 4);
    const wage = Object.fromEntries(res.body.workers.map((w) => [w.employee_id, w.wage_amount]));
    assert.equal(wage[noy.id], 80 * res.body.rate);
    assert.equal(wage[mon.id], 50 * res.body.rate);
    assert.equal((await full()) - fullBefore, 30, 'only plant tanks become plant full tanks');

    // A: brought 100, washed 60 -> 60 full waiting, 40 not washed yet
    const a = await cust(agentA);
    assert.equal(a.tanks_stored, 100);
    assert.equal(a.tanks_ready, 60);
    const sum = (await admin.get(`/tank-stock?date=${D1}`)).body.agents.find((x) => x.id === agentA.id);
    assert.deepEqual({ stored: sum.stored, ready: sum.ready, unwashed: sum.unwashed, brought: sum.brought, washed: sum.washed }, { stored: 100, ready: 60, unwashed: 40, brought: 100, washed: 60 });

    // A picks up 50: stored 50, ready 10 (40 still to wash)
    const q = await admin.post('/sales/quote', { sale_date: D1, shift: 'MORNING', channel: 'AGENT', customer_id: agentA.id, items: [{ product_id: fill.id, qty: 50 }] });
    assert.equal(q.body.stored.ready, 60);
    const sale = await admin.post('/sales', { sale_date: D1, shift: 'MORNING', channel: 'AGENT', customer_id: agentA.id, items: [{ product_id: fill.id, qty: 50 }] });
    assert.equal(sale.status, 201, JSON.stringify(sale.body));
    assert.deepEqual([(await cust(agentA)).tanks_stored, (await cust(agentA)).tanks_ready], [50, 10]);
    // Voiding the bill puts both back
    await admin.post(`/sales/${sale.body.id}/void`, { reason: 'ທົດສອບ' });
    assert.deepEqual([(await cust(agentA)).tanks_stored, (await cust(agentA)).tanks_ready], [100, 60]);
  });

  test('counted together with owner lines: the wage splits evenly, the owners still split', async () => {
    const res = await admin.post('/production/batches', {
      batch_date: D2, worker_ids: [noy.id, mon.id],
      lines: [{ customer_id: agentA.id, qty: 40 }, { customer_id: null, qty: 20 }],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.qty_washed, 60);
    assert.equal(res.body.plant_qty, 20);
    assert.deepEqual(res.body.workers.map((w) => w.wage_amount), [30 * res.body.rate, 30 * res.body.rate]);
    assert.equal((await cust(agentA)).tanks_ready, 100, 'all 100 of A are washed now');
  });

  test('bad lines are refused', async () => {
    const post = (lines, extra = {}) => admin.post('/production/batches', { batch_date: D2, lines, ...extra });
    assert.equal((await post([{ employee_id: noy.id, customer_id: retail.id, qty: 5 }])).status, 400, 'retail customers have no tanks here');
    assert.equal((await post([{ employee_id: noy.id, customer_id: null, qty: 5 }, { customer_id: null, qty: 5 }])).status, 400, 'mixed per person and together');
    assert.equal((await post([{ employee_id: noy.id, customer_id: null, qty: 5 }, { employee_id: noy.id, customer_id: null, qty: 3 }])).status, 400, 'same worker and owner twice');
    assert.equal((await post([{ employee_id: noy.id, qty: 5 }], { plant_qty: 5 })).status, 400, 'lines decide the plant tanks');
    assert.equal((await post([])).status, 400);
  });

  test('wash pay: pay ໜ່ອຍ any day, the payslip leaves it out, void gives it back', async () => {
    assert.equal((await office.get('/wash-pay/unpaid')).status, 403);
    const rate = (await models.CompanySetting.findOne()).wash_rate;
    const un = await admin.get(`/wash-pay/unpaid?up_to=${D2}`);
    const n1 = un.body.people.find((p) => p.employee_id === noy.id);
    assert.equal(n1.amount, (80 + 30) * rate);
    assert.equal(n1.qty_x100, 11000);

    // Only up to the 9th: the 80 tanks
    const before = await balance();
    const changed = await admin.post('/wash-pay', { employee_id: noy.id, money_account_id: acc.id, paid_on: D2, up_to: D1, expected_amount: 1 });
    assert.equal(changed.body.error.code, 'AMOUNT_CHANGED');
    const p1 = await admin.post('/wash-pay', { employee_id: noy.id, money_account_id: acc.id, paid_on: D2, up_to: D1, expected_amount: 80 * rate });
    assert.equal(p1.status, 201, JSON.stringify(p1.body));
    assert.match(p1.body.payment_no, /^WP-2027-\d{5}$/);
    assert.equal(p1.body.amount, 80 * rate);
    assert.equal(before - (await balance()), 80 * rate);
    const exp = await models.Expense.findOne({ where: { wash_payment_id: p1.body.id } });
    assert.equal(exp.amount, 80 * rate);
    assert.equal((await admin.post(`/expenses/${exp.id}/void`, { reason: 'x' })).status, 409, 'the expense is voided through its payment');
    assert.equal((await admin.post('/wash-pay', { employee_id: noy.id, money_account_id: acc.id, paid_on: D2, up_to: D1 })).body.error.code, 'NOTHING_TO_PAY');

    // The paid wash record cannot be voided
    const batch = await models.ProductionBatch.findOne({ where: { batch_date: D1 }, order: [['id', 'DESC']] });
    assert.equal((await admin.post(`/production/batches/${batch.id}/void`, { reason: 'x' })).body.error.code, 'WASH_PAID');

    // The monthly page shows only the unpaid 30 tanks for ໜ່ອຍ
    const month = await admin.get('/payroll?period=2027-02');
    assert.equal(month.body.rows.find((r) => r.employee_id === noy.id).wash_amount, 30 * rate);

    // Void: money back, the 80 tanks unpaid again
    const v = await admin.post(`/wash-pay/${p1.body.id}/void`, { reason: 'ຈ່າຍຜິດ' });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(await balance(), before);
    assert.equal((await admin.get(`/wash-pay/unpaid?up_to=${D2}`)).body.people.find((p) => p.employee_id === noy.id).amount, 110 * rate);

    // ມອນ gets paid by the monthly payslip instead: then wash pay has nothing for that month
    const slip = await admin.post('/payroll/pay', { employee_id: mon.id, period: '2027-02', money_account_id: acc.id, paid_on: '2027-02-28' });
    assert.equal(slip.status, 201, JSON.stringify(slip.body));
    assert.equal(slip.body.wash_amount, 80 * rate);
    assert.equal((await admin.get(`/wash-pay/unpaid?up_to=${D2}`)).body.people.find((p) => p.employee_id === mon.id), undefined);
  });

  // Owner 2026-12-11: pay in whole thousands, the kip under 1,000 waits for the next payment
  test('wash pay rounds down to 1,000 and carries the rest to the next payment', async () => {
    const rate = (await models.CompanySetting.findOne()).wash_rate;
    assert.equal(rate, 1000, 'this test reads the numbers at 1,000 a tank');
    const team = [];
    for (const name of ['ກ (wp)', 'ຂ (wp)', 'ຄ (wp)']) team.push((await admin.post('/master/employees', { nickname: name, is_washer: true })).body);
    const [ka] = team;
    const wash = async (date, qty) => {
      const res = await admin.post('/production/batches', { batch_date: date, worker_ids: team.map((e) => e.id), qty_washed: qty, plant_qty: 0 });
      assert.equal(res.status, 201, JSON.stringify(res.body));
    };
    const unpaidKa = async (upTo) => (await admin.get(`/wash-pay/unpaid?up_to=${upTo}`)).body.people.find((p) => p.employee_id === ka.id);

    // 1 tank for 3 people: 334 / 333 / 333, under 1,000 -> nothing to pay yet
    await admin.post('/tank-intakes', { intake_date: '2027-03-01', customer_id: agentA.id, qty: 301 });
    await wash('2027-03-01', 1);
    let u = await unpaidKa('2027-03-01');
    assert.deepEqual([u.amount, u.carry_in, u.pay_amount, u.carry_out], [334, 0, 0, 334]);
    assert.equal((await admin.post('/wash-pay', { employee_id: ka.id, money_account_id: acc.id, paid_on: '2027-03-01', up_to: '2027-03-01' })).body.error.code, 'UNDER_PAY_UNIT');

    // + 100 tanks: 100,000 / 3 = 33,334 for ກ -> 33,668 owed, pays 33,000, carries 668
    await wash('2027-03-02', 100);
    u = await unpaidKa('2027-03-02');
    assert.deepEqual([u.amount, u.pay_amount, u.carry_out], [33668, 33000, 668]);
    const before = await balance();
    const p1 = await admin.post('/wash-pay', { employee_id: ka.id, money_account_id: acc.id, paid_on: '2027-03-02', up_to: '2027-03-02', expected_amount: 33000 });
    assert.equal(p1.status, 201, JSON.stringify(p1.body));
    assert.deepEqual([p1.body.amount, p1.body.carry_in, p1.body.carry_out], [33668, 0, 668]);
    assert.equal(before - (await balance()), 33000, 'only whole thousands leave the account');
    assert.equal((await models.Expense.findOne({ where: { wash_payment_id: p1.body.id } })).amount, 33000);

    // + 200 tanks: 66,667 for ກ + 668 carried = 67,335 -> pays 67,000, carries 335
    await wash('2027-03-03', 200);
    u = await unpaidKa('2027-03-03');
    assert.deepEqual([u.amount, u.carry_in, u.pay_amount, u.carry_out], [66667, 668, 67000, 335]);
    const p2 = await admin.post('/wash-pay', { employee_id: ka.id, money_account_id: acc.id, paid_on: '2027-03-03', up_to: '2027-03-03', expected_amount: 67000 });
    assert.equal(p2.status, 201, JSON.stringify(p2.body));
    assert.equal(before - (await balance()), 100000, '33,000 + 67,000');

    // The first payment's carried kip is inside the second: void the second first
    assert.equal((await admin.post(`/wash-pay/${p1.body.id}/void`, { reason: 'x' })).body.error.code, 'CARRY_USED');
    assert.equal((await admin.post(`/wash-pay/${p2.body.id}/void`, { reason: 'x' })).status, 200);
    assert.equal((await admin.post(`/wash-pay/${p1.body.id}/void`, { reason: 'x' })).status, 200);
    assert.equal(await balance(), before);
    u = await unpaidKa('2027-03-03');
    assert.deepEqual([u.amount, u.carry_in, u.pay_amount, u.carry_out], [100335, 0, 100000, 335], 'all owed again, nothing lost');
  });

  // The monthly payslip shares the same carry: it pays whole thousands too
  test('payslip rounds down to 1,000 and its carry goes on to the next wash payment', async () => {
    const ka = (await models.Employee.findOne({ where: { nickname: 'ກ (wp)' } }));
    const row = (await admin.get('/payroll?period=2027-03')).body.rows.find((r) => r.employee_id === ka.id);
    assert.deepEqual([row.net_amount, row.carry_in, row.pay_amount, row.carry_out], [100335, 0, 100000, 335]);

    const before = await balance();
    const slip = await admin.post('/payroll/pay', { employee_id: ka.id, period: '2027-03', money_account_id: acc.id, paid_on: '2027-03-31' });
    assert.equal(slip.status, 201, JSON.stringify(slip.body));
    assert.deepEqual([slip.body.net_amount, slip.body.carry_in, slip.body.carry_out], [100335, 0, 335]);
    assert.equal(before - (await balance()), 100000, 'only whole thousands leave the account');
    const exps = await models.Expense.findAll({ where: { payroll_id: slip.body.id, status: 'ACTIVE' } });
    assert.equal(exps.reduce((s, e) => s + Number(e.amount), 0), 100000);

    // April: 3 tanks for 3 people = 1,000 each; ກ has 335 waiting -> pays 1,000, carries 335
    await admin.post('/tank-intakes', { intake_date: '2027-04-01', customer_id: agentA.id, qty: 3 });
    const w = await admin.post('/production/batches', { batch_date: '2027-04-01', worker_ids: (await models.Employee.findAll({ where: { nickname: ['ກ (wp)', 'ຂ (wp)', 'ຄ (wp)'] } })).map((e) => e.id), qty_washed: 3, plant_qty: 0 });
    assert.equal(w.status, 201, JSON.stringify(w.body));
    const u = (await admin.get('/wash-pay/unpaid?up_to=2027-04-01')).body.people.find((p) => p.employee_id === ka.id);
    assert.deepEqual([u.amount, u.carry_in, u.pay_amount, u.carry_out], [1000, 335, 1000, 335]);
    const wp = await admin.post('/wash-pay', { employee_id: ka.id, money_account_id: acc.id, paid_on: '2027-04-01', up_to: '2027-04-01', expected_amount: 1000 });
    assert.equal(wp.status, 201, JSON.stringify(wp.body));

    // The payslip's carry is inside that wash payment: void the wash payment first
    assert.equal((await admin.post(`/payroll/${slip.body.id}/void`, { reason: 'x' })).body.error.code, 'CARRY_USED');
    assert.equal((await admin.post(`/wash-pay/${wp.body.id}/void`, { reason: 'x' })).status, 200);
    assert.equal((await admin.post(`/payroll/${slip.body.id}/void`, { reason: 'x' })).status, 200);
    assert.equal(await balance(), before);
  });
});
