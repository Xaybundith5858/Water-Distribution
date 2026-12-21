// Read-only tank counts on payments: how many water tanks each payment paid for, from the bills it went to.
// x100 whole numbers: 400 = 4 tanks, 231 = about 2.3. Free and bonus tanks are not paid for, so not counted.
const { models, sequelize, loginAs, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('payments show the tanks they paid for', () => {
  let admin;
  let cust;
  let w20;
  let cash;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });

  before(async () => {
    admin = api(await loginAs());
    cust = (await admin.post('/master/customers', { name: 'ບ້ານ ຕຸກ (pay-tanks)', category: 'RETAIL' })).body;
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    await admin.post(`/customers/${cust.id}/prices`, { product_id: w20.id, price: 13000, effective_from: '2026-01-01' });
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (pay-tanks)', type: 'CASH' })).body;
  });

  const bill = async (qty) => {
    const res = await admin.post('/sales', { customer_id: cust.id, channel: 'VILLAGE', shift: 'MORNING', sale_date: today, items: [{ product_id: w20.id, qty }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  const pay = async (amount) => {
    const res = await admin.post('/payments', { customer_id: cust.id, amount, method: 'CASH', money_account_id: cash.id });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };

  test('a bill paid in full: all its tanks (4 x 13,000 = 52,000 -> 4 tanks)', async () => {
    const s = await bill(4);
    assert.equal(s.grand_total, 52000);
    const p = await pay(52000);
    assert.equal(p.bill_tanks_x100, 400);
    assert.deepEqual(p.allocations.map((a) => [a.sale_id, a.tanks_x100]), [[s.id, 400]]);
    const list = await admin.get(`/payments?customer_id=${cust.id}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.find((x) => x.id === p.id).bill_tanks_x100, 400);
  });

  test('a part payment: its share of the tanks (30,000 of 52,000 -> 2.31 tanks)', async () => {
    await bill(4);
    const p = await pay(30000);
    assert.equal(p.bill_tanks_x100, 231);
    // the rest of that bill: 22,000 -> 1.69 tanks; together the bill's 4 tanks
    const rest = await pay(22000);
    assert.equal(rest.bill_tanks_x100, 169);
    assert.equal(p.bill_tanks_x100 + rest.bill_tanks_x100, 400);
  });

  test('nothing is written: tank counts leave money and balances as they were', async () => {
    const c = (await models.Customer.findByPk(cust.id)).get({ plain: true });
    assert.equal(c.balance_due, 0);
    assert.equal((await models.MoneyAccount.findByPk(cash.id)).balance, 104000);
  });
});

describe('bills and debts show their tanks', () => {
  let admin;
  let cust;
  let w20;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });

  before(async () => {
    admin = api(await loginAs());
    cust = (await admin.post('/master/customers', { name: 'ບ້ານ ໜີ້ຕຸກ (pay-tanks)', category: 'RETAIL' })).body;
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    await admin.post(`/customers/${cust.id}/prices`, { product_id: w20.id, price: 13000, effective_from: '2026-01-01' });
  });

  test('the sales list gives each bill its water tanks', async () => {
    const s = await admin.post('/sales', { customer_id: cust.id, channel: 'VILLAGE', shift: 'MORNING', sale_date: today, items: [{ product_id: w20.id, qty: 5 }] });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const list = await admin.get(`/sales?customer_id=${cust.id}`);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.data.find((x) => x.id === s.body.id).tanks, { total: 5, charged: 5, free: 0 });
  });

  test('debtors: the unpaid tanks behind the debt (5 tanks, 26,000 of 65,000 paid -> 3 tanks owed)', async () => {
    const cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ ໜີ້ຕຸກ (pay-tanks)', type: 'CASH' })).body;
    const p = await admin.post('/payments', { customer_id: cust.id, amount: 26000, method: 'CASH', money_account_id: cash.id });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    const r = await admin.get('/reports/receivables');
    assert.equal(r.status, 200);
    const row = r.body.customers.find((c) => c.customer_id === cust.id);
    assert.equal(row.owing, 39000);
    assert.equal(row.owing_tanks_x100, 300);
  });
});
