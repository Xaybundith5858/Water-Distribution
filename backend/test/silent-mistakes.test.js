// Entries that used to save without a word and left the money in the wrong place (2026-12-31):
// cash into a bank account, a back-dated bill's money counted today, a debt nobody can be asked for.
const { models, sequelize, loginAs, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('silent mistakes', () => {
  let admin;
  let customer;
  let walkIn;
  let w20;
  let cash;
  let bank;
  const OLD = '2025-02-10';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());
  const dayOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date(d));
  const sale = (body) => admin.post('/sales', { sale_date: today, shift: 'MORNING', channel: 'VILLAGE', customer_id: customer.id, items: [{ product_id: w20.id, qty: 2 }], ...body });
  const counts = async () => [await models.Sale.count(), await models.Payment.count(), await models.MoneyMovement.count()];
  const lastMove = (accountId) => models.MoneyMovement.findOne({ where: { money_account_id: accountId }, order: [['id', 'DESC']] });

  before(async () => {
    admin = api(await loginAs());
    customer = (await admin.post('/master/customers', { name: 'ລູກຄ້າ (sm)', category: 'RETAIL' })).body;
    walkIn = await models.Customer.findOne({ where: { code: 'C0000' } });
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    for (const c of [customer, walkIn]) await admin.post(`/customers/${c.id}/prices`, { product_id: w20.id, price: 13000, effective_from: '2025-01-01' });
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (sm)', type: 'CASH' })).body;
    bank = (await admin.post('/master/money-accounts', { name: 'ທະນາຄານ (sm)', type: 'BANK' })).body;
  });

  test('cash goes to a cash account, a transfer to a bank: the other way saves nothing', async () => {
    const start = await counts();
    for (const [method, account] of [['CASH', bank], ['TRANSFER', cash]]) {
      const res = await sale({ payment: { method, money_account_id: account.id, amount: 26000 } });
      assert.deepEqual([res.status, res.body.error.code], [409, 'ACCOUNT_METHOD']);
    }
    assert.deepEqual(await counts(), start);
    const owing = (await sale({})).body;
    assert.equal((await admin.post('/payments', { customer_id: customer.id, amount: 26000, method: 'CASH', money_account_id: bank.id })).body.error.code, 'ACCOUNT_METHOD');
    assert.equal((await admin.post('/payments', { customer_id: customer.id, amount: 26000, method: 'TRANSFER', money_account_id: bank.id })).status, 201);
    assert.equal((await models.Sale.findByPk(owing.id)).balance_due, 0);
  });

  test('a back-dated bill paid on the spot: the money is dated the bill day, or the day given', async () => {
    const paidDay = async (res) => {
      assert.equal(res.status, 201, JSON.stringify(res.body));
      const alloc = await models.PaymentAllocation.findOne({ where: { sale_id: res.body.id } });
      return dayOf((await models.Payment.findByPk(alloc.payment_id)).paid_at);
    };
    const payment = { method: 'CASH', money_account_id: cash.id, amount: 26000 };
    assert.equal(await paidDay(await sale({ sale_date: OLD, payment })), OLD);
    assert.equal(dayOf((await lastMove(cash.id)).moved_at), OLD);
    assert.equal(await paidDay(await sale({ sale_date: OLD, payment: { ...payment, paid_at: '2025-02-12T12:00' } })), '2025-02-12');
    assert.equal(await paidDay(await sale({ payment })), today);
  });

  test('a back-dated expense leaves the account on its own day', async () => {
    const cat = await models.ExpenseCategory.findOne({ where: { is_active: true } });
    const body = { category_id: cat.id, amount: 1000, money_account_id: cash.id, description: 'sm' };
    assert.equal((await admin.post('/expenses', { ...body, expense_date: OLD })).status, 201);
    assert.equal(dayOf((await lastMove(cash.id)).moved_at), OLD);
    assert.equal((await admin.post('/expenses', { ...body, expense_date: today })).status, 201);
    assert.equal(dayOf((await lastMove(cash.id)).moved_at), today);
  });

  test('the walk-in customer pays at once: no debt, no part payment, no opening debt', async () => {
    const start = await counts();
    const mine = (body) => sale({ customer_id: walkIn.id, ...body });
    assert.equal((await mine({})).body.error.code, 'WALKIN_DEBT');
    assert.equal((await mine({ payment: { method: 'CASH', money_account_id: cash.id, amount: 20000 } })).body.error.code, 'WALKIN_DEBT');
    assert.equal((await admin.post('/sales/opening', { customer_id: walkIn.id, sale_date: today, amount: 5000 })).body.error.code, 'WALKIN_DEBT');
    assert.deepEqual(await counts(), start);
    const paid = await mine({ payment: { method: 'CASH', money_account_id: cash.id, amount: 26000 } });
    assert.deepEqual([paid.status, paid.body.balance_due], [201, 0]);
  });
});
