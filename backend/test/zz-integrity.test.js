// Runs last (file name): after every other test has written its documents, all cached balances
// must still equal what the documents and ledgers add up to.
const { models, sequelize } = require('./helpers');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const integrity = require('../src/services/integrityService');

after(() => sequelize.close());

test('the checks catch a balance that drifts from its documents', async () => {
  const t = await sequelize.transaction();
  try {
    const customer = await models.Customer.findOne({ order: [['id', 'ASC']], transaction: t });
    await customer.update({ balance_due: customer.balance_due + 1 }, { transaction: t });
    const account = await models.MoneyAccount.findOne({ order: [['id', 'ASC']], transaction: t });
    await account.update({ balance: account.balance + 1 }, { transaction: t });
    const failures = await integrity.run(t);
    assert.ok(failures.customer_balance, 'customer drift found');
    assert.ok(failures.money_balance, 'money drift found');
  } finally {
    await t.rollback();
  }
});

test('after the whole suite every balance matches its documents', async () => {
  assert.deepEqual(await integrity.run(), {});
});

test('reports agree with plain SQL and with each other', async () => {
  const reports = require('../src/services/reportService');
  const one = async (sql) => Number((await sequelize.query(sql, { type: sequelize.QueryTypes.SELECT }))[0].v);
  const owing = await one('SELECT COALESCE(SUM(balance_due), 0) AS v FROM customers');
  const recv = await reports.receivables();
  assert.equal(recv.total, owing);
  const admin = { permissions: ['reports.view'] };
  const dash = await reports.dashboard({}, admin);
  assert.equal(dash.money.owing_total, owing);

  const range = { date_from: '2023-01-01', date_to: '2025-12-31' };
  const summary = await reports.salesSummary(range);
  const profit = await reports.profit(range);
  const revenue = await one(`SELECT COALESCE(SUM(total), 0) AS v FROM sales WHERE status = 'COMPLETED' AND sale_date BETWEEN '2023-01-01' AND '2025-12-31'`);
  const spent = await one(`SELECT COALESCE(SUM(amount), 0) AS v FROM expenses WHERE status = 'ACTIVE' AND expense_date BETWEEN '2023-01-01' AND '2025-12-31'`);
  assert.equal(summary.totals.revenue, revenue);
  assert.equal(profit.revenue, revenue);
  assert.equal(summary.days.reduce((s, d) => s + d.revenue, 0), revenue);
  assert.equal(summary.customers.reduce((s, c) => s + c.revenue, 0), revenue);
  assert.equal(summary.channels.reduce((s, c) => s + c.revenue, 0), revenue);
  assert.equal(profit.expenses, spent);
  assert.equal(profit.categories.reduce((s, c) => s + c.amount, 0), spent);
  assert.equal(profit.profit, revenue - spent);
});
